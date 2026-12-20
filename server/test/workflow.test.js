// End-to-end API workflow with FAKE AWS clients (see helpers.js) and temp directories.
// Proves our server code works as a whole. Does NOT prove real AWS credentials/permissions.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { createAwsProvider } from '../src/providers/aws.js';
import { createLocalStorage } from '../src/storage/local.js';
import { createS3Storage } from '../src/storage/s3.js';
import { createLocalRecipeStore } from '../src/recipes/local.js';
import { createDynamoRecipeStore } from '../src/recipes/dynamo.js';
import { mockProvider } from '../src/providers/mock.js';
import { languageStatus } from '../src/config.js';
import { awsErr, converseReply, fakeClient, fakeS3, TEST_CFG, wavBytes } from './helpers.js';

const TRANSCRIPT = 'This is my tomato rasam. Heat two spoons of oil. Add mustard seeds. Boil for ten minutes. Serve with rice.';
const MODEL = {
  dishName: 'Tomato Rasam', dishNameSpoken: 'my tomato rasam',
  ingredients: [
    { name: 'oil', qtyText: '2 spoons', status: 'stated', spoken: 'two spoons of oil', accompaniment: false },
    { name: 'mustard seeds', qtyText: null, status: 'missing', spoken: null, accompaniment: false },
    { name: 'rice', qtyText: null, status: 'missing', spoken: null, accompaniment: true },
  ],
  steps: [{ text: 'Heat the oil.' }, { text: 'Add mustard seeds.' }, { text: 'Boil for ten minutes.', timerSeconds: 600, timeText: '10 min', timeSpoken: 'ten minutes' }],
  clarifications: [], aiSuggestions: [],
};

function harness({ bedrock, transcribeText = TRANSCRIPT, failTranscribe = false } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'andaaz-'));
  const s3 = fakeS3();
  const transcribe = fakeClient((name, input) => {
    if (name === 'StartTranscriptionJobCommand') {
      if (failTranscribe) throw awsErr('BadRequestException', 'language not supported');
      s3.objects.set(`${input.OutputBucketName}/${input.OutputKey}`, Buffer.from(JSON.stringify({ results: { transcripts: [{ transcript: transcribeText }] } })));
    }
    if (name === 'GetTranscriptionJobCommand') return { TranscriptionJob: { TranscriptionJobStatus: 'COMPLETED' } };
    return {};
  });
  const br = bedrock || fakeClient(() => converseReply(MODEL));
  const provider = createAwsProvider({ clients: { s3, transcribe, bedrock: br }, cfg: TEST_CFG, sleepFn: async () => {} });
  const app = createApp({
    provider,
    storage: createLocalStorage({ dir: path.join(tmp, 'up') }),
    recipes: createLocalRecipeStore({ dir: path.join(tmp, 'rec') }),
    cfg: { ...TEST_CFG, maxUploadMb: 5, corsOrigin: '*', familyId: 'fam', aws: TEST_CFG, verified: { transcribe: ['ta'], translate: [], structure: [] } },
  });
  return new Promise((resolve) => {
    const server = app.listen(0, () => resolve({ base: `http://127.0.0.1:${server.address().port}`, server, s3, br, transcribe, provider, tmp }));
  });
}

const upload = async (base, language = 'en') => {
  const f = new FormData();
  f.append('audio', new Blob([wavBytes()], { type: 'audio/wav' }), 'rec.wav');
  f.append('language', language);
  f.append('source', 'recording');
  return (await fetch(`${base}/api/audio`, { method: 'POST', body: f })).json();
};
const json = (base, p, method, body) => fetch(`${base}${p}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const poll = async (base, jobId) => {
  for (let i = 0; i < 50; i++) {
    const j = await (await fetch(`${base}/api/transcribe/${jobId}`)).json();
    if (j.status !== 'processing') return j;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('job never finished');
};

test('FULL WORKFLOW: upload -> transcribe -> structure -> translate -> save -> list -> open -> delete', async () => {
  const h = await harness();
  try {
    const health = await (await fetch(`${h.base}/api/health`)).json();
    assert.equal(health.mode, 'aws');
    assert.equal(health.features.transcribe, true);
    assert.equal(health.languages.ta.transcribe, 'verified');
    assert.equal(health.languages.ml.transcribe, 'untested', 'unlisted languages are never claimed');

    // 1-2. record + upload
    const { audio } = await upload(h.base);
    assert.match(audio.id, /^aud_/);

    // 3. transcribe (async job)
    const start = await json(h.base, '/api/transcribe', 'POST', { audioId: audio.id, language: 'en' });
    assert.equal(start.status, 202);
    const { jobId } = await start.json();
    const done = await poll(h.base, jobId);
    assert.equal(done.status, 'completed');
    assert.equal(done.transcript, TRANSCRIPT);
    assert.equal(done.transcriptSource, 'aws-transcribe');

    // same audio + language again: served from cache, no second AWS job
    const jobsBefore = h.transcribe.calls.filter((c) => c.name === 'StartTranscriptionJobCommand').length;
    const again = await (await json(h.base, '/api/transcribe', 'POST', { audioId: audio.id, language: 'en' })).json();
    assert.equal(again.cached, true);
    assert.equal(h.transcribe.calls.filter((c) => c.name === 'StartTranscriptionJobCommand').length, jobsBefore);

    // 4-6. structure with Bedrock + missing info
    const proc = await (await fetch(`${h.base}/api/process`, { method: 'POST', body: (() => { const f = new FormData(); f.append('language', 'en'); f.append('transcript', done.transcript); f.append('transcriptSource', 'aws-transcribe'); return f; })() })).json();
    assert.equal(proc.processor, 'bedrock');
    assert.equal(proc.recipe.title, 'Tomato Rasam');
    assert.equal(proc.recipe.ingredients.length, 3);
    const seeds = proc.recipe.ingredients.find((i) => i.name === 'mustard seeds');
    assert.ok(proc.recipe.clarifications.some((c) => c.ref === seeds.id), 'missing amount -> question');
    assert.equal(proc.recipe.steps[2].timerSeconds, 600);

    // 7. translate
    h.br.send = async () => converseReply({
      title: 'தக்காளி ரசம்',
      ingredients: proc.recipe.ingredients.map((i) => ({ id: i.id, name: `${i.name}-ta`, qtyText: i.qtyText ? '2 ஸ்பூன்' : null })),
      steps: proc.recipe.steps.map((s) => ({ id: s.id, text: s.timerSeconds ? '10 நிமிடம் கொதிக்க விடவும்.' : 'செய்யவும்.' })),
    });
    const tr = await (await json(h.base, '/api/translate', 'POST', { recipe: { ...proc.recipe, language: 'en' }, targetLanguage: 'ta' })).json();
    assert.equal(tr.translation.language, 'ta');
    assert.equal(tr.translation.steps.length, 3);

    // 8. save
    const recipe = { id: 'r_abc123xyz', status: 'saved', language: 'en', title: 'Tomato Rasam', transcript: done.transcript,
      originalTranscript: done.transcript, ingredients: proc.recipe.ingredients, steps: proc.recipe.steps, serverAudio: { id: audio.id },
      translations: { ta: tr.translation } };
    assert.equal((await json(h.base, `/api/recipes/${recipe.id}`, 'PUT', recipe)).status, 200);

    // 9. list + open
    const list = await (await fetch(`${h.base}/api/recipes`)).json();
    assert.equal(list.recipes.length, 1);
    const opened = await (await fetch(`${h.base}/api/recipes/${recipe.id}`)).json();
    assert.equal(opened.recipe.originalTranscript, TRANSCRIPT);
    assert.equal(opened.recipe.translations.ta.language, 'ta');

    // original audio still playable
    const audioRes = await fetch(`${h.base}/api/audio/${audio.id}/file`);
    assert.equal(audioRes.status, 200);
    assert.equal(Buffer.from(await audioRes.arrayBuffer()).equals(wavBytes()), true, 'original bytes unchanged');

    // delete removes the recipe and its audio
    assert.equal((await fetch(`${h.base}/api/recipes/${recipe.id}`, { method: 'DELETE' })).status, 200);
    assert.equal((await fetch(`${h.base}/api/recipes/${recipe.id}`)).status, 404);
    assert.equal((await fetch(`${h.base}/api/audio/${audio.id}`)).status, 404);
  } finally {
    h.server.close();
  }
});

test('transcribe failure is reported through the job, with the AWS reason; audio is kept', async () => {
  const h = await harness({ failTranscribe: true });
  try {
    const { audio } = await upload(h.base, 'ml');
    const { jobId } = await (await json(h.base, '/api/transcribe', 'POST', { audioId: audio.id, language: 'ml' })).json();
    const done = await poll(h.base, jobId);
    assert.equal(done.status, 'failed');
    assert.match(done.error, /not supported/);
    assert.equal((await fetch(`${h.base}/api/audio/${audio.id}`)).status, 200, 'recording is not lost');
  } finally { h.server.close(); }
});

test('Bedrock failure on /process is reported as structureError (client labels its fallback)', async () => {
  const h = await harness({ bedrock: fakeClient(() => { throw awsErr('AccessDeniedException'); }) });
  try {
    const f = new FormData(); f.append('language', 'en'); f.append('transcript', TRANSCRIPT);
    const res = await fetch(`${h.base}/api/process`, { method: 'POST', body: f });
    const j = await res.json();
    assert.equal(res.status, 200);
    assert.equal(j.recipe, null);
    assert.match(j.structureError, /Amazon Bedrock failed/);
    assert.equal(j.transcript, TRANSCRIPT, 'transcript is preserved');
  } finally { h.server.close(); }
});

test('transcribe input validation', async () => {
  const h = await harness();
  try {
    assert.equal((await json(h.base, '/api/transcribe', 'POST', { audioId: '../etc/passwd', language: 'en' })).status, 400);
    assert.equal((await json(h.base, '/api/transcribe', 'POST', { audioId: `aud_${'0'.repeat(32)}`, language: 'en' })).status, 404);
    const { audio } = await upload(h.base);
    assert.equal((await json(h.base, '/api/transcribe', 'POST', { audioId: audio.id, language: 'fr' })).status, 400);
    assert.equal((await fetch(`${h.base}/api/transcribe/job_nope`)).status, 404);
  } finally { h.server.close(); }
});

test('demo mode (no AWS): transcribe says so plainly; nothing is faked', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'andaaz-'));
  const app = createApp({ provider: mockProvider, storage: createLocalStorage({ dir: tmp }), recipes: createLocalRecipeStore({ dir: tmp }) });
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const { audio } = await upload(base);
    const res = await json(base, '/api/transcribe', 'POST', { audioId: audio.id, language: 'ta' });
    assert.equal(res.status, 501);
    assert.match((await res.json()).error, /Amazon Transcribe/);
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.mode, 'mock');
    assert.equal(health.aws, null);
    assert.ok(Object.values(health.languages).every((l) => l.transcribe === 'untested'));
  } finally { server.close(); }
});

test('recipes API rejects bad ids, mismatched ids and malformed bodies', async () => {
  const h = await harness();
  try {
    assert.equal((await json(h.base, '/api/recipes/bad-id', 'PUT', { id: 'bad-id', ingredients: [], steps: [] })).status, 400);
    assert.equal((await json(h.base, '/api/recipes/r_abc123xyz', 'PUT', { id: 'r_other00001', ingredients: [], steps: [] })).status, 400);
    assert.equal((await json(h.base, '/api/recipes/r_abc123xyz', 'PUT', { id: 'r_abc123xyz' })).status, 400);
    assert.equal((await json(h.base, '/api/recipes/r_abc123xyz', 'PUT', [])).status, 400);
    assert.equal((await fetch(`${h.base}/api/recipes/..%2f..%2fetc`)).status, 404);
    assert.equal((await fetch(`${h.base}/api/recipes/r_missing0001`, { method: 'DELETE' })).status, 404);
  } finally { h.server.close(); }
});

test('language status never claims anything that is not listed as verified', () => {
  const s = languageStatus({ aws: { transcribeCodes: TEST_CFG.transcribeCodes }, verified: { transcribe: ['hi'], translate: [], structure: [] } });
  assert.equal(s.hi.transcribe, 'verified');
  assert.equal(s.ta.transcribe, 'untested');
  assert.equal(s.hi.translate, 'untested');
});

// ----------------------------------------------------- S3 + DynamoDB stores ---

test('S3 audio storage: save / read / range / update / delete (fake S3)', async () => {
  const s3 = fakeS3();
  const store = createS3Storage({ client: s3, bucket: 'b' });
  const id = `aud_${'b'.repeat(32)}`;
  const buf = Buffer.from('0123456789');
  const rec = await store.save({ id, buffer: buf, ext: 'wav', mime: 'audio/wav', meta: { originalName: 'x.wav', sha256: 'h' } });
  assert.equal(rec.storage, 's3');
  assert.ok(s3.objects.has(`b/audio/${id}.wav`));
  assert.equal((await store.getRecord(id)).size, 10);
  const part = await store.openStream(id, { start: 2, end: 4 });
  const chunks = []; for await (const c of part.stream) chunks.push(c);
  assert.equal(Buffer.concat(chunks).toString(), '234');
  assert.equal((await store.updateRecord(id, { transcription: { status: 'completed' } })).transcription.status, 'completed');
  assert.equal(await store.remove(id), true);
  assert.equal(await store.getRecord(id), null);
  assert.equal(await store.openStream(id), null);
  await assert.rejects(createS3Storage({ client: s3, bucket: '' }).save({ id, buffer: buf, ext: 'wav', mime: 'audio/wav', meta: {} }), /S3_BUCKET/);
});

test('DynamoDB recipe store: put / get / list (sorted) / delete (fake DynamoDB)', async () => {
  const items = new Map();
  const ddb = fakeClient((name, input) => {
    if (name === 'PutCommand') { items.set(`${input.Item.familyId}|${input.Item.recipeId}`, input.Item); return {}; }
    if (name === 'GetCommand') return { Item: items.get(`${input.Key.familyId}|${input.Key.recipeId}`) };
    if (name === 'DeleteCommand') { const k = `${input.Key.familyId}|${input.Key.recipeId}`; const old = items.get(k); items.delete(k); return { Attributes: old }; }
    if (name === 'QueryCommand') return { Items: [...items.values()].filter((i) => i.familyId === input.ExpressionAttributeValues[':f']) };
    throw new Error(name);
  });
  const store = createDynamoRecipeStore({ client: ddb, table: 'AndaazRecipes' });
  await store.put('fam', { id: 'r_aaaaaa01', title: 'A', ingredients: [], steps: [], updatedAt: 1 });
  await new Promise((r) => setTimeout(r, 5));
  await store.put('fam', { id: 'r_aaaaaa02', title: 'B', ingredients: [], steps: [] });
  await store.put('other', { id: 'r_aaaaaa03', title: 'C', ingredients: [], steps: [] });
  const list = await store.list('fam');
  assert.deepEqual(list.map((r) => r.title), ['B', 'A'], 'newest first, other families excluded');
  assert.equal((await store.get('fam', 'r_aaaaaa01')).title, 'A');
  assert.equal(await store.get('fam', 'nope'), null);
  assert.equal(await store.remove('fam', 'r_aaaaaa01'), true);
  assert.equal(await store.remove('fam', 'r_aaaaaa01'), false);
  const putCall = ddb.calls.find((c) => c.name === 'PutCommand').input;
  assert.equal(putCall.TableName, 'AndaazRecipes');
  assert.equal(putCall.Item.familyId, 'fam');
});
