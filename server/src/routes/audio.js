import { Router } from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import { config, SUPPORTED_LANGUAGES } from '../config.js';
import { validateAudio, safeDisplayName } from '../audio/validate.js';
import { isValidAudioId } from '../storage/local.js';
import { HttpError } from '../httpError.js';


/** What the browser is allowed to see about a stored recording. No server paths. */
export function publicAudio(record) {
  return {
    id: record.id,
    originalName: record.originalName,
    mime: record.mime,
    size: record.size,
    sha256: record.sha256,
    source: record.source, // 'recording' | 'upload'
    language: record.language,
    durationSeconds: record.durationSeconds ?? null,
    uploadedAt: record.uploadedAt,
    storage: record.storage,
    url: `/api/audio/${record.id}/file`,
    // Uploading never transcribes by itself: transcription is a separate, explicit step (POST /api/transcribe).
    transcription: record.transcription || { status: 'pending' },
  };
}

export function createAudioRouter({ storage }) {
  const router = Router();

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 1, fields: 10, fieldSize: 1024 },
  });

  // POST /api/audio   multipart: audio (file), language, source, durationSeconds
  router.post('/', upload.single('audio'), async (req, res, next) => {
    try {
      if (!req.file) throw new HttpError(400, 'No audio file was received. Send one file in the “audio” field.');

      const language = String(req.body.language || 'en');
      if (!SUPPORTED_LANGUAGES.includes(language)) {
        throw new HttpError(400, `Unsupported language “${language}”.`);
      }
      const source = req.body.source === 'recording' ? 'recording' : 'upload';

      let durationSeconds = null;
      if (req.body.durationSeconds !== undefined && req.body.durationSeconds !== '') {
        const d = Number(req.body.durationSeconds);
        if (Number.isFinite(d) && d >= 0 && d < 24 * 3600) durationSeconds = Math.round(d);
      }

      const check = validateAudio(
        { buffer: req.file.buffer, originalName: req.file.originalname, declaredMime: req.file.mimetype },
        { maxBytes: config.maxUploadMb * 1024 * 1024 },
      );
      if (!check.ok) throw new HttpError(check.status, check.error);

      const id = `aud_${crypto.randomBytes(16).toString('hex')}`;
      const record = await storage.save({
        id,
        buffer: req.file.buffer, // the original bytes, stored untouched
        ext: check.ext,
        mime: check.mime,
        meta: {
          originalName: safeDisplayName(req.file.originalname),
          sha256: crypto.createHash('sha256').update(req.file.buffer).digest('hex'),
          source,
          language,
          container: check.container,
          durationSeconds,
          uploadedAt: new Date().toISOString(),
        },
      });

      res.status(201).json({ audio: publicAudio(record) });
    } catch (err) {
      next(err);
    }
  });

  const needRecord = async (req) => {
    if (!isValidAudioId(req.params.id)) throw new HttpError(404, 'Recording not found.');
    const record = await storage.getRecord(req.params.id);
    if (!record) throw new HttpError(404, 'Recording not found.');
    return record;
  };

  // GET /api/audio/:id   -> metadata
  router.get('/:id', async (req, res, next) => {
    try {
      res.json({ audio: publicAudio(await needRecord(req)) });
    } catch (err) {
      next(err);
    }
  });

  // GET /api/audio/:id/file   -> the original bytes (supports Range so players can seek)
  router.get('/:id/file', async (req, res, next) => {
    try {
      const record = await needRecord(req);
      const total = record.size;

      let range = null;
      const header = req.headers.range;
      if (header) {
        const m = /^bytes=(\d*)-(\d*)$/.exec(header);
        if (!m || (m[1] === '' && m[2] === '')) {
          res.set('Content-Range', `bytes */${total}`);
          throw new HttpError(416, 'Invalid range.');
        }
        let start;
        let end;
        if (m[1] === '') {
          start = Math.max(0, total - Number(m[2])); // suffix range
          end = total - 1;
        } else {
          start = Number(m[1]);
          end = m[2] === '' ? total - 1 : Math.min(Number(m[2]), total - 1);
        }
        if (start > end || start >= total) {
          res.set('Content-Range', `bytes */${total}`);
          throw new HttpError(416, 'Range not satisfiable.');
        }
        range = { start, end };
      }

      const opened = await storage.openStream(record.id, range);
      if (!opened) throw new HttpError(404, 'Recording not found.');

      res.set({
        'Content-Type': record.mime,
        'Accept-Ranges': 'bytes',
        'Content-Length': String(range ? range.end - range.start + 1 : total),
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': 'inline',
      });
      if (range) {
        res.status(206).set('Content-Range', `bytes ${range.start}-${range.end}/${total}`);
      }
      opened.stream.on('error', next);
      opened.stream.pipe(res);
    } catch (err) {
      next(err);
    }
  });

  // DELETE /api/audio/:id
  router.delete('/:id', async (req, res, next) => {
    try {
      const record = await needRecord(req);
      await storage.remove(record.id);
      res.json({ deleted: true, id: record.id });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
