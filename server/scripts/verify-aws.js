#!/usr/bin/env node
// Verifies YOUR real AWS setup, step by step, and prints exactly what works.
//
//   npm run verify:aws                                   # credentials, S3, DynamoDB, Bedrock (structure + translate)
//   npm run verify:aws -- --audio ./paati.m4a --lang ta  # ALSO runs a real Amazon Transcribe job
//   npm run verify:aws -- --translate ta                 # translation target language to test (default: ta)
//
// Nothing is claimed that was not observed. At the end it prints the VERIFIED_* lines
// to paste into server/.env for the languages that really worked.

import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { STSClient, GetCallerIdentityCommand } from '@aws-sdk/client-sts';
import { S3Client, HeadBucketCommand, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { DynamoDBClient, DescribeTableCommand } from '@aws-sdk/client-dynamodb';
import { config } from '../src/config.js';
import { createAwsProvider } from '../src/providers/aws.js';
import { createLocalStorage } from '../src/storage/local.js';
import { validateAudio } from '../src/audio/validate.js';

const args = process.argv.slice(2);
const arg = (name, d = null) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : d; };
const a = config.aws;
const results = [];
const verified = { transcribe: [], structure: [], translate: [] };
const mark = (ok, name, detail = '') => { results.push(ok); console.log(`${ok ? '  PASS' : '  FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`); return ok; };
const skip = (name, why) => console.log(`  SKIP  ${name} — ${why}`);
const msg = (e) => `${e?.name || 'Error'}: ${String(e?.message || e).slice(0, 220)}`;

console.log(`\nAndaaz Se — AWS verification   region=${a.region}  bucket=${a.bucket || '(unset)'}  model=${a.bedrockModelId || '(unset)'}\n`);

// 1. credentials
try {
  const id = await new STSClient({ region: a.region }).send(new GetCallerIdentityCommand({}));
  mark(true, 'AWS credentials', `account ${id.Account}`);
} catch (e) {
  mark(false, 'AWS credentials', `${msg(e)}\n        -> run "aws configure" or "aws sso login", then try again (docs/AWS_SETUP.md, step 2)`);
  console.log('\nCannot continue without credentials.\n');
  process.exit(1);
}

// 2. S3
if (!a.bucket) skip('S3 bucket', 'S3_BUCKET is not set');
else {
  const s3 = new S3Client({ region: a.region });
  try {
    await s3.send(new HeadBucketCommand({ Bucket: a.bucket }));
    const key = `tmp/verify-${Date.now()}.txt`;
    await s3.send(new PutObjectCommand({ Bucket: a.bucket, Key: key, Body: 'ok' }));
    const got = await (await s3.send(new GetObjectCommand({ Bucket: a.bucket, Key: key }))).Body.transformToString();
    await s3.send(new DeleteObjectCommand({ Bucket: a.bucket, Key: key }));
    mark(got === 'ok', 'S3 bucket write/read/delete', a.bucket);
  } catch (e) { mark(false, 'S3 bucket', msg(e)); }
}

// 3. DynamoDB
if (config.recipeStore !== 'dynamodb') skip('DynamoDB table', 'RECIPE_STORE is not "dynamodb"');
else {
  try {
    const t = await new DynamoDBClient({ region: a.region }).send(new DescribeTableCommand({ TableName: a.table }));
    const keys = t.Table.KeySchema.map((k) => `${k.AttributeName}:${k.KeyType}`).join(', ');
    const okKeys = keys.includes('familyId:HASH') && keys.includes('recipeId:RANGE');
    mark(okKeys, `DynamoDB table ${a.table}`, okKeys ? `status ${t.Table.TableStatus}` : `wrong keys (${keys}); need familyId (HASH) + recipeId (RANGE)`);
  } catch (e) { mark(false, `DynamoDB table ${a.table}`, msg(e)); }
}

const provider = createAwsProvider();

// 4. Bedrock: structuring
const SAMPLE = "This is my grandmother's tomato rasam. First heat two spoons of oil. Add one teaspoon mustard seeds and curry leaves. Then add three chopped tomatoes and a little tamarind. Add salt to taste and boil for ten minutes. Serve with rice.";
let recipe = null;
if (!a.bedrockModelId) skip('Bedrock', 'BEDROCK_MODEL_ID is not set');
else {
  try {
    recipe = await provider.structure({ text: SAMPLE, language: 'en' });
    const leaves = recipe.ingredients.find((i) => /curry/.test(i.name));
    const oil = recipe.ingredients.find((i) => i.name === 'oil');
    const okShape = recipe.steps.length >= 4 && recipe.ingredients.length >= 5;
    const noInvention = !leaves || leaves.status === 'missing';
    mark(okShape, 'Bedrock: structured recipe', `${recipe.ingredients.length} ingredients, ${recipe.steps.length} steps, ${recipe.clarifications.length} questions`);
    mark(noInvention && oil?.status === 'stated', 'Bedrock: did not invent the curry-leaf amount', `curry leaves status = ${leaves?.status}`);
    if (okShape && noInvention) verified.structure.push('en');

    const target = arg('translate', 'ta');
    try {
      const t = await provider.translate({ recipe: { ...recipe, language: 'en' }, targetLanguage: target });
      mark(true, `Bedrock: translation en -> ${target} (numbers verified by our checker)`, `title: ${t.title}`);
      console.log('        Read it: does it look right to a speaker of that language?');
      console.log(`        ${t.steps.slice(0, 2).map((s) => s.text).join('\n        ')}`);
      verified.translate.push(target); // still needs a human glance; printed below as a suggestion only
    } catch (e) { mark(false, `Bedrock: translation en -> ${target}`, msg(e)); }
  } catch (e) { mark(false, 'Bedrock: structured recipe', msg(e)); }
}

// 5. Transcribe (needs a real audio file in the language being tested)
const audioPath = arg('audio');
const lang = arg('lang', 'en');
if (!audioPath) skip('Amazon Transcribe', 'pass --audio <file> --lang <en|ta|hi|te|ml> to run a real job (it costs a few cents at most)');
else if (!a.bucket) skip('Amazon Transcribe', 'S3_BUCKET is not set');
else {
  try {
    const buf = fs.readFileSync(audioPath);
    const check = validateAudio({ buffer: buf, originalName: path.basename(audioPath), declaredMime: '' }, { maxBytes: 25 * 1024 * 1024 });
    if (!check.ok) throw new Error(check.error);
    const tmp = fs.mkdtempSync('/tmp/andaaz-verify-');
    const storage = createLocalStorage({ dir: tmp });
    const record = await storage.save({ id: `aud_${'c'.repeat(32)}`, buffer: buf, ext: check.ext, mime: check.mime, meta: { container: check.container } });
    record.container = check.container;
    const t0 = Date.now();
    const out = await provider.transcribeAudio({ record, storage, language: lang });
    mark(!!out.text, `Amazon Transcribe (${out.languageCode})`, `${Math.round((Date.now() - t0) / 1000)} s`);
    console.log('\n        TRANSCRIPT:\n        ' + out.text.replace(/\n/g, '\n        ') + '\n');
    console.log(`        Compare this with what was actually said. Only if it is accurate, add "${lang}" to VERIFIED_TRANSCRIBE_LANGUAGES.\n`);
    if (out.text) verified.transcribe.push(lang);
    fs.rmSync(tmp, { recursive: true, force: true });
  } catch (e) { mark(false, `Amazon Transcribe (${config.aws.transcribeCodes[lang]})`, msg(e)); }
}

console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed.`);
console.log('\nWhen you have personally checked the quality, put the languages you are happy with into server/.env:');
console.log(`  VERIFIED_TRANSCRIBE_LANGUAGES=${verified.transcribe.join(',')}   # only after comparing the transcript with the audio`);
console.log(`  VERIFIED_STRUCTURE_LANGUAGES=${verified.structure.join(',')}`);
console.log(`  VERIFIED_TRANSLATE_LANGUAGES=${verified.translate.join(',')}   # only after a speaker has read the translation`);
console.log('The app will describe a language as working only if it is listed there.\n');
process.exit(results.every(Boolean) ? 0 : 1);
