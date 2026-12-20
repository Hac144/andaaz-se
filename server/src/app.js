import express from 'express';
import cors from 'cors';
import multer from 'multer';
import { config, SUPPORTED_LANGUAGES, languageStatus } from './config.js';
import { getProvider } from './providers/index.js';
import { getStorage } from './storage/index.js';
import { getRecipeStore } from './recipes/index.js';
import { validateAudio } from './audio/validate.js';
import { createAudioRouter } from './routes/audio.js';
import { createRecipesRouter } from './routes/recipes.js';
import { createJobStore } from './jobs/transcription.js';
import { isValidAudioId } from './storage/local.js';
import { HttpError } from './httpError.js';

const MAX_CONCURRENT_TRANSCRIPTIONS = 3; // cost + quota guard

export function createApp({
  provider = getProvider(),
  storage = getStorage(),
  recipes = getRecipeStore(),
  jobs = createJobStore(),
  cfg = config,
} = {}) {
  const app = express();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: cfg.maxUploadMb * 1024 * 1024, files: 1 },
  });

  app.use(cors({ origin: cfg.corsOrigin }));
  app.use(express.json({ limit: '1mb' }));

  // What can this server really do? The UI shows this honestly.
  // "configured" means settings are present; `aws.*.lastOkAt` is set only after a real AWS call succeeded.
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      mode: provider.name === 'aws' ? 'aws' : 'mock',
      features: {
        ...provider.features,
        audioUpload: true,
        audioStorage: storage.name, // 'local' (dev) or 's3'
        recipeStore: recipes.name, // 'local' (dev) or 'dynamodb'
        maxUploadMb: cfg.maxUploadMb,
      },
      aws: provider.name === 'aws' ? { region: cfg.aws.region, ...provider.status } : null,
      // Per-language truth. "untested" until the owner verifies it and lists it in the VERIFIED_* env vars.
      languages: languageStatus(cfg),
    });
  });

  // Audio upload / playback / delete.
  app.use('/api/audio', createAudioRouter({ storage }));

  // Saved recipes (the family cookbook).
  app.use('/api/recipes', createRecipesRouter({ recipes, storage, familyId: cfg.familyId }));

  // ---- Speech-to-text: start a job, then poll it -----------------------------
  app.post('/api/transcribe', async (req, res, next) => {
    try {
      const { audioId, language } = req.body || {};
      if (!isValidAudioId(audioId)) throw new HttpError(400, 'Upload the audio first, then ask for transcription with its audioId.');
      if (!SUPPORTED_LANGUAGES.includes(language)) throw new HttpError(400, `Unsupported language “${language}”.`);
      const record = await storage.getRecord(audioId);
      if (!record) throw new HttpError(404, 'Recording not found. Upload it again.');

      // Never pay twice for the same audio + language.
      const prev = record.transcription;
      if (prev?.status === 'completed' && prev.language === language && prev.text) {
        return res.json({
          status: 'completed',
          cached: true,
          transcript: prev.text,
          transcriptSource: prev.source,
          languageCode: prev.languageCode,
        });
      }

      // Fail fast and clearly if the provider cannot transcribe at all (demo mode).
      if (!provider.features.transcribe) {
        await provider.transcribeAudio({}); // throws NotConnectedError (501) in demo mode, 503 if unconfigured
      }

      if (jobs.processing() >= MAX_CONCURRENT_TRANSCRIPTIONS) {
        throw new HttpError(429, 'Several recordings are being transcribed right now. Wait a minute and try again.');
      }
      const job = jobs.start(
        async () => {
          await storage.updateRecord(audioId, { transcription: { status: 'processing', language } }).catch(() => {});
          try {
            const t = await provider.transcribeAudio({ record, storage, language });
            await storage
              .updateRecord(audioId, {
                transcription: {
                  status: 'completed', language, text: t.text, source: t.source, languageCode: t.languageCode,
                  at: new Date().toISOString(),
                },
              })
              .catch(() => {});
            return t;
          } catch (e) {
            await storage.updateRecord(audioId, { transcription: { status: 'failed', language, error: e.message } }).catch(() => {});
            throw e;
          }
        },
        { audioId, language },
      );
      res.status(202).json({ status: 'processing', jobId: job.id });
    } catch (e) {
      next(e);
    }
  });

  app.get('/api/transcribe/:jobId', (req, res) => {
    const job = jobs.get(req.params.jobId);
    if (!job) return res.status(404).json({ error: 'Transcription job not found. Start it again.' });
    if (job.status === 'processing') return res.json({ status: 'processing', elapsedSeconds: Math.round((Date.now() - job.startedAt) / 1000) });
    if (job.status === 'failed') return res.json({ status: 'failed', error: job.error.message, httpStatus: job.error.status });
    res.json({
      status: 'completed',
      transcript: job.result.text,
      transcriptSource: job.result.source,
      languageCode: job.result.languageCode,
    });
  });

  // ---- Transcript (typed, captions or transcribed) -> structured recipe -------
  app.post('/api/process', upload.single('audio'), async (req, res, next) => {
    try {
      const language = String(req.body.language || 'en');
      if (!SUPPORTED_LANGUAGES.includes(language)) {
        return res.status(400).json({ error: `Unsupported language “${language}”.` });
      }
      const typed = String(req.body.transcript || '').trim();
      const audio = req.file || null;
      if (audio) {
        const check = validateAudio(
          { buffer: audio.buffer, originalName: audio.originalname, declaredMime: audio.mimetype },
          { maxBytes: cfg.maxUploadMb * 1024 * 1024 },
        );
        if (!check.ok) return res.status(check.status).json({ error: check.error });
      }
      if (!typed && !audio) {
        return res.status(400).json({ error: 'Send an audio file, a transcript, or both.' });
      }
      if (typed.length > 30000) return res.status(413).json({ error: 'The transcript is too long (30,000 characters at most).' });

      const transcript = typed;
      const transcriptSource = typed ? String(req.body.transcriptSource || 'typed') : 'none';
      let notice = null;
      if (!typed && audio) {
        notice =
          'Audio sent here is not transcribed. Upload it with /api/audio, then transcribe it with /api/transcribe (needs Amazon Transcribe; not available in demo mode).';
      }

      let recipe = null;
      let structureError = null;
      if (transcript) {
        try {
          recipe = await provider.structure({ text: transcript, language });
        } catch (e) {
          if (e.status === 501) {
            /* demo mode: the browser's local parser takes over */
          } else if (e instanceof HttpError) {
            structureError = e.message; // AWS/Bedrock problem: tell the client so it can label its fallback
          } else {
            throw e;
          }
        }
      }

      const processor = recipe ? recipe.processor || (provider.name === 'aws' ? 'bedrock' : provider.name) : null;
      res.json({ transcript, transcriptSource, recipe, processor, notice, structureError });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/translate', async (req, res, next) => {
    try {
      const { recipe, targetLanguage } = req.body || {};
      if (!recipe || typeof recipe !== 'object' || !SUPPORTED_LANGUAGES.includes(targetLanguage)) {
        return res.status(400).json({ error: 'A recipe and a supported target language are required.' });
      }
      if (recipe.language === targetLanguage) {
        return res.status(400).json({ error: 'The recipe is already in that language.' });
      }
      const translation = await provider.translate({ recipe, targetLanguage });
      res.json({ translation });
    } catch (err) {
      next(err);
    }
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: `Audio is larger than ${cfg.maxUploadMb} MB.` });
    }
    if (err.name === 'MulterError') {
      const msg =
        err.code === 'LIMIT_UNEXPECTED_FILE'
          ? 'Send exactly one file, in the “audio” field.'
          : 'The upload was not formatted correctly.';
      return res.status(400).json({ error: msg });
    }
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'The request body is not valid JSON.' });
    }
    if (err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'The request is too large.' });
    }
    const status = err.status || 500;
    if (status >= 500) console.error('[server]', err.name, String(err.message || '').slice(0, 300)); // message only: never dump request bodies or credentials
    res.status(status).json({ error: err.status ? err.message : 'Something went wrong on the server.' });
  });

  return app;
}
