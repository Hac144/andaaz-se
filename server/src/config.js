import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// All configuration comes from environment variables on the SERVER.
// Secrets never go to the browser and are never logged.
//
// PROVIDER=mock      -> no AWS calls (default; clearly labelled "demo mode" in the UI)
// PROVIDER=aws       -> Amazon Transcribe + Amazon Bedrock
// STORAGE=local|s3   -> where original audio lives
// RECIPE_STORE=local|dynamodb -> where saved recipes live

const here = path.dirname(fileURLToPath(import.meta.url));
const env = (k, d = '') => (process.env[k] ?? d).toString().trim();
const list = (v) => v.split(',').map((s) => s.trim()).filter(Boolean);

const provider = env('PROVIDER', 'mock').toLowerCase();
const storage = env('STORAGE', 'local').toLowerCase();
const recipeStore = env('RECIPE_STORE', 'local').toLowerCase();

export const SUPPORTED_LANGUAGES = ['en', 'ta', 'hi', 'te', 'ml'];

// Amazon Transcribe language codes we ASK for. Being in this table means
// "we will send this code to AWS", NOT "it works". Whether it works is decided
// by the person who tested it: see VERIFIED_TRANSCRIBE_LANGUAGES below.
const DEFAULT_TRANSCRIBE_CODES = { en: 'en-IN', ta: 'ta-IN', hi: 'hi-IN', te: 'te-IN', ml: 'ml-IN' };

function parseOverrides(raw) {
  // "en=en-US,hi=hi-IN"
  const out = {};
  for (const pair of list(raw)) {
    const [k, v] = pair.split('=').map((s) => s.trim());
    if (SUPPORTED_LANGUAGES.includes(k) && /^[a-z]{2,3}-[A-Z]{2}$/.test(v || '')) out[k] = v;
  }
  return out;
}

export const config = {
  port: Number(process.env.PORT) || 8787,
  provider: provider === 'aws' ? 'aws' : 'mock',
  storage: storage === 's3' ? 's3' : 'local',
  recipeStore: recipeStore === 'dynamodb' ? 'dynamodb' : 'local',
  corsOrigin: env('CORS_ORIGIN', 'http://localhost:5173'),
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB) || 25,
  // Local development storage. Git-ignored. Not for production.
  uploadDir: path.resolve(env('UPLOAD_DIR') || path.join(here, '..', 'uploads')),
  recipeDir: path.resolve(env('RECIPE_DIR') || path.join(here, '..', 'data', 'recipes')),
  // One shared cookbook per deployment until sign-in is added (see README: limitations).
  familyId: env('FAMILY_ID', 'default').replace(/[^A-Za-z0-9_-]/g, '') || 'default',
  aws: {
    // Region is not secret. Credentials are read by the AWS SDK from the standard
    // chain (IAM role, SSO, env vars, ~/.aws) — never hard-coded, never sent to the client.
    region: env('AWS_REGION', 'ap-south-1'),
    bucket: env('S3_BUCKET'),
    table: env('DDB_TABLE', 'AndaazRecipes'),
    bedrockModelId: env('BEDROCK_MODEL_ID'),
    // Bedrock may be enabled in a different region than the rest of the app.
    bedrockRegion: env('BEDROCK_REGION') || env('AWS_REGION', 'ap-south-1'),
    transcribePollMs: Number(process.env.TRANSCRIBE_POLL_MS) || 3000,
    transcribeTimeoutMs: (Number(process.env.TRANSCRIBE_TIMEOUT_SEC) || 600) * 1000,
    transcribeCodes: { ...DEFAULT_TRANSCRIBE_CODES, ...parseOverrides(env('TRANSCRIBE_LANGUAGE_OVERRIDES')) },
  },
  // Languages YOU have tested end-to-end and want the UI to describe as working.
  // Empty by default on purpose: nothing is claimed until you run `npm run verify:aws`.
  verified: {
    transcribe: list(env('VERIFIED_TRANSCRIBE_LANGUAGES')).filter((l) => SUPPORTED_LANGUAGES.includes(l)),
    translate: list(env('VERIFIED_TRANSLATE_LANGUAGES')).filter((l) => SUPPORTED_LANGUAGES.includes(l)),
    structure: list(env('VERIFIED_STRUCTURE_LANGUAGES')).filter((l) => SUPPORTED_LANGUAGES.includes(l)),
  },
};

/** Per-language status the UI can show honestly. */
export function languageStatus(cfg = config) {
  const out = {};
  for (const code of SUPPORTED_LANGUAGES) {
    const flag = (kind) => (cfg.verified[kind].includes(code) ? 'verified' : 'untested');
    out[code] = {
      transcribeCode: cfg.aws.transcribeCodes[code],
      transcribe: flag('transcribe'),
      structure: flag('structure'),
      translate: flag('translate'),
    };
  }
  return out;
}
