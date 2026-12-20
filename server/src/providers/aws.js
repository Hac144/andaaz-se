// AWS provider: Amazon Transcribe (speech-to-text) and Amazon Bedrock (recipe
// structuring + translation). These are REAL calls. Credentials come from the
// standard AWS credential chain on the server (env vars, ~/.aws, SSO or an IAM role).
//
// Clients are injectable so the logic can be unit-tested with fake clients
// (see test/aws-provider.test.js). Those tests prove OUR logic; they do not prove
// your AWS account is set up. Run `npm run verify:aws` for that.

import crypto from 'node:crypto';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import {
  TranscribeClient,
  StartTranscriptionJobCommand,
  GetTranscriptionJobCommand,
  DeleteTranscriptionJobCommand,
} from '@aws-sdk/client-transcribe';
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { config } from '../config.js';
import { HttpError } from '../httpError.js';
import {
  STRUCTURE_SYSTEM_PROMPT,
  TRANSLATE_SYSTEM_PROMPT,
  extractJson,
  normalizeStructured,
  normalizeTranslation,
  structureUserPrompt,
  translateUserPrompt,
  translationPayload,
} from '../ai/recipeAi.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Amazon Transcribe accepts these media formats. AAC-in-ADTS (.aac) is not one of them.
const MEDIA_FORMAT = { mp3: 'mp3', mp4: 'mp4', m4a: 'm4a', wav: 'wav', flac: 'flac', ogg: 'ogg', oga: 'ogg', opus: 'ogg', webm: 'webm' };
const CONTAINER_FORMAT = { mp3: 'mp3', wav: 'wav', flac: 'flac', ogg: 'ogg', webm: 'webm' };

export function transcribeMediaFormat(record) {
  if (record.container && CONTAINER_FORMAT[record.container]) return CONTAINER_FORMAT[record.container];
  if (record.container === 'mp4') return record.ext === 'm4a' ? 'm4a' : 'mp4';
  return MEDIA_FORMAT[record.ext] || null;
}

/** Turn an AWS SDK error into a message a person can act on. Never includes credentials. */
export function friendlyAwsError(e, what) {
  const name = e?.name || 'Error';
  const hint = {
    AccessDeniedException: 'The AWS identity used by the server is not allowed to do this. Check the IAM policy in docs/AWS_SETUP.md.',
    AccessDenied: 'The AWS identity used by the server is not allowed to do this. Check the IAM policy in docs/AWS_SETUP.md.',
    UnrecognizedClientException: 'AWS did not accept the server’s credentials. Run `aws sts get-caller-identity` on the server machine.',
    InvalidSignatureException: 'AWS did not accept the server’s credentials. Run `aws sts get-caller-identity` on the server machine.',
    ExpiredTokenException: 'The AWS session has expired. Sign in again (aws sso login) and restart the server.',
    CredentialsProviderError: 'No AWS credentials were found on the server. See docs/AWS_SETUP.md.',
    ResourceNotFoundException: 'AWS could not find the model, table or job. Check BEDROCK_MODEL_ID / DDB_TABLE and the region.',
    NoSuchBucket: 'The S3 bucket in S3_BUCKET does not exist in this region.',
    ThrottlingException: 'AWS is rate-limiting requests. Wait a moment and try again.',
    TooManyRequestsException: 'AWS is rate-limiting requests. Wait a moment and try again.',
    ModelNotReadyException: 'The Bedrock model is still starting. Try again shortly.',
    ValidationException: 'AWS rejected the request (for example the model ID is wrong or not available in this region).',
    BadRequestException: 'AWS rejected the request. The audio or language may not be supported in this region.',
    LimitExceededException: 'AWS Transcribe job limit reached. Try again in a minute.',
  }[name];
  const status = name.startsWith('Throttl') || name === 'TooManyRequestsException' ? 429 : 502;
  return new HttpError(status, `${what} failed (${name}). ${hint || 'See the server log for details.'}`);
}

async function streamToBuffer(stream) {
  const chunks = [];
  for await (const c of stream) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks);
}

/**
 * @param {{ clients?: {s3?:any, transcribe?:any, bedrock?:any}, cfg?: typeof config.aws, sleepFn?: Function }} [opts]
 */
export function createAwsProvider({ clients = {}, cfg = config.aws, sleepFn = sleep } = {}) {
  let s3 = clients.s3;
  let transcribe = clients.transcribe;
  let bedrock = clients.bedrock;
  const getS3 = () => (s3 ||= new S3Client({ region: cfg.region }));
  const getTranscribe = () => (transcribe ||= new TranscribeClient({ region: cfg.region }));
  const getBedrock = () => (bedrock ||= new BedrockRuntimeClient({ region: cfg.bedrockRegion || cfg.region }));

  // What really happened last time, so the UI can be honest ("configured" is not "works").
  const status = {
    transcribe: { configured: !!cfg.bucket, lastOkAt: null, lastError: null },
    bedrock: { configured: !!cfg.bedrockModelId, lastOkAt: null, lastError: null },
  };
  const ok = (k) => {
    status[k].lastOkAt = new Date().toISOString();
    status[k].lastError = null;
  };
  const bad = (k, e) => {
    status[k].lastError = `${e?.name || 'Error'}`;
  };

  // -------------------------------------------------------------- Bedrock ---

  async function converse({ system, user, maxTokens = 4096 }) {
    if (!cfg.bedrockModelId) {
      throw new HttpError(503, 'Amazon Bedrock is not configured: set BEDROCK_MODEL_ID in server/.env (see docs/AWS_SETUP.md).');
    }
    let res;
    try {
      res = await getBedrock().send(
        new ConverseCommand({
          modelId: cfg.bedrockModelId,
          system: [{ text: system }],
          messages: [{ role: 'user', content: [{ text: user }] }],
          inferenceConfig: { maxTokens, temperature: 0 },
        }),
      );
    } catch (e) {
      bad('bedrock', e);
      console.error('[bedrock]', e?.name, String(e?.message || '').slice(0, 300));
      throw friendlyAwsError(e, 'Amazon Bedrock');
    }
    if (res.stopReason === 'max_tokens') {
      throw new HttpError(502, 'The AI reply was too long and was cut off. Try a shorter recording.');
    }
    return (res.output?.message?.content || []).map((b) => b.text || '').join('');
  }

  /** Ask for JSON; if the reply is unusable, try once more with a stern reminder. */
  async function converseJson(args, validate) {
    let lastErr;
    for (let attempt = 0; attempt < 2; attempt++) {
      const text = await converse(
        attempt === 0
          ? args
          : { ...args, user: `${args.user}\n\nYour previous reply was not valid. Reply with ONE JSON object only, exactly in the requested shape.` },
      );
      try {
        const out = validate(extractJson(text));
        ok('bedrock');
        return out;
      } catch (e) {
        lastErr = e;
      }
    }
    bad('bedrock', lastErr);
    throw new HttpError(502, `The AI reply could not be used (${lastErr.message}). Nothing was saved from it.`);
  }

  // ------------------------------------------------------------ Transcribe --

  async function transcribeAudio({ record, storage, language }) {
    const code = cfg.transcribeCodes[language];
    if (!code) throw new HttpError(400, `No Amazon Transcribe language code is configured for “${language}”.`);
    if (!cfg.bucket) {
      throw new HttpError(503, 'Amazon Transcribe needs an S3 bucket: set S3_BUCKET in server/.env (see docs/AWS_SETUP.md).');
    }
    const format = transcribeMediaFormat(record);
    if (!format) {
      throw new HttpError(415, `Amazon Transcribe cannot read “.${record.ext}” audio. Use MP3, M4A, WAV, FLAC, OGG or WebM.`);
    }

    const jobName = `andaaz-${record.id.slice(4, 20)}-${Date.now()}`;
    const tmpKey = `tmp/transcribe-in/${record.id}.${record.ext}`;
    const outKey = `tmp/transcribe-out/${jobName}.json`;
    let uploadedTmp = false;
    let jobStarted = false;

    try {
      // 1. Put the audio where Transcribe can read it.
      const opened = await storage.openStream(record.id);
      if (!opened) throw new HttpError(404, 'The recording was not found. Upload it again.');
      const bytes = await streamToBuffer(opened.stream);
      try {
        await getS3().send(new PutObjectCommand({ Bucket: cfg.bucket, Key: tmpKey, Body: bytes, ContentType: record.mime }));
        uploadedTmp = true;
      } catch (e) {
        bad('transcribe', e);
        console.error('[s3]', e?.name, String(e?.message || '').slice(0, 300));
        throw friendlyAwsError(e, 'Copying the audio to Amazon S3');
      }

      // 2. Start the job.
      try {
        await getTranscribe().send(
          new StartTranscriptionJobCommand({
            TranscriptionJobName: jobName,
            LanguageCode: code,
            MediaFormat: format,
            Media: { MediaFileUri: `s3://${cfg.bucket}/${tmpKey}` },
            OutputBucketName: cfg.bucket,
            OutputKey: outKey,
          }),
        );
        jobStarted = true;
      } catch (e) {
        bad('transcribe', e);
        console.error('[transcribe]', e?.name, String(e?.message || '').slice(0, 300));
        const err = friendlyAwsError(e, 'Starting Amazon Transcribe');
        // Keep AWS's own explanation for bad requests: it names the unsupported language/format.
        if (e?.name === 'BadRequestException' && e?.message) err.message += ` AWS said: ${String(e.message).slice(0, 200)}`;
        throw err;
      }

      // 3. Wait for it.
      const deadline = Date.now() + cfg.transcribeTimeoutMs;
      for (;;) {
        let job;
        try {
          const r = await getTranscribe().send(new GetTranscriptionJobCommand({ TranscriptionJobName: jobName }));
          job = r.TranscriptionJob;
        } catch (e) {
          bad('transcribe', e);
          throw friendlyAwsError(e, 'Checking the transcription job');
        }
        const st = job?.TranscriptionJobStatus;
        if (st === 'COMPLETED') break;
        if (st === 'FAILED') {
          const why = String(job.FailureReason || 'unknown reason').slice(0, 300);
          bad('transcribe', { name: 'JobFailed' });
          throw new HttpError(422, `Amazon Transcribe could not transcribe this audio: ${why}`);
        }
        if (Date.now() > deadline) {
          throw new HttpError(504, 'Transcription is taking too long. Try a shorter recording.');
        }
        await sleepFn(cfg.transcribePollMs);
      }

      // 4. Read the result from our own bucket (no public URL needed).
      let json;
      try {
        const obj = await getS3().send(new GetObjectCommand({ Bucket: cfg.bucket, Key: outKey }));
        json = JSON.parse(await obj.Body.transformToString());
      } catch (e) {
        bad('transcribe', e);
        throw friendlyAwsError(e, 'Reading the transcript from Amazon S3');
      }
      const text = String(json?.results?.transcripts?.[0]?.transcript || '').trim();
      if (!text) throw new HttpError(422, 'No speech was detected in the audio. Check the language you chose and that the recording is audible.');
      ok('transcribe');
      return { text, source: 'aws-transcribe', languageCode: code, jobName };
    } finally {
      // Best-effort cleanup of temporary copies (never blocks the result).
      const quiet = (p) => Promise.resolve(p).catch(() => {});
      if (uploadedTmp) quiet(getS3().send(new DeleteObjectCommand({ Bucket: cfg.bucket, Key: tmpKey })));
      if (jobStarted) {
        quiet(getS3().send(new DeleteObjectCommand({ Bucket: cfg.bucket, Key: outKey })));
        quiet(getTranscribe().send(new DeleteTranscriptionJobCommand({ TranscriptionJobName: jobName })));
      }
    }
  }

  return {
    name: 'aws',
    // "configured" = settings are present. Whether they WORK is shown by `status` after a real call.
    get features() {
      return { transcribe: !!cfg.bucket, bedrock: !!cfg.bedrockModelId, translate: !!cfg.bedrockModelId };
    },
    get status() {
      return JSON.parse(JSON.stringify(status));
    },

    transcribeAudio,

    async structure({ text, language }) {
      const { recipe, report } = await converseJson(
        { system: STRUCTURE_SYSTEM_PROMPT, user: structureUserPrompt(text, language) },
        (raw) => normalizeStructured(raw, text, { modelId: cfg.bedrockModelId }),
      );
      if (report.downgraded.length) console.warn('[bedrock] unverified claims downgraded:', report.downgraded.length);
      return recipe;
    },

    async translate({ recipe, targetLanguage }) {
      const payload = translationPayload(recipe);
      if (!payload.steps.length && !payload.ingredients.length) {
        throw new HttpError(400, 'There is nothing to translate yet.');
      }
      const t = await converseJson(
        { system: TRANSLATE_SYSTEM_PROMPT, user: translateUserPrompt(payload, targetLanguage, recipe.language || 'en') },
        (raw) => normalizeTranslation(raw, recipe),
      );
      return {
        ...t,
        language: targetLanguage,
        machineTranslated: true,
        processor: 'bedrock',
        model: cfg.bedrockModelId,
        createdAt: new Date().toISOString(),
        translationId: crypto.randomBytes(6).toString('hex'),
      };
    },
  };
}

export const awsProvider = createAwsProvider();
