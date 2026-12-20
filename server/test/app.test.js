import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { mockProvider } from '../src/providers/mock.js';

let server;
let base;

test.before(async () => {
  await new Promise((resolve) => {
    server = createApp({ provider: mockProvider }).listen(0, () => {
      base = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});
test.after(() => server.close());

// A buffer carrying a real WAV signature (Phase 2 validates audio contents).
const wavLike = Buffer.alloc(2048, 7);
Buffer.from('RIFF\x00\x10\x00\x00WAVEfmt ', 'latin1').copy(wavLike, 0);

const form = (fields, file) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  if (file) f.append('audio', new Blob([file], { type: 'audio/wav' }), 'a.wav');
  return f;
};

test('health reports mock mode and no fake capabilities', async () => {
  const j = await (await fetch(`${base}/api/health`)).json();
  assert.equal(j.mode, 'mock');
  assert.equal(j.features.transcribe, false);
  assert.equal(j.features.bedrock, false);
});

test('process passes a typed transcript through unchanged', async () => {
  const res = await fetch(`${base}/api/process`, { method: 'POST', body: form({ language: 'en', transcript: 'Boil water.' }) });
  const j = await res.json();
  assert.equal(res.status, 200);
  assert.equal(j.transcript, 'Boil water.');
  assert.equal(j.recipe, null);
});

test('audio without transcript is NOT given an invented transcript', async () => {
  const res = await fetch(`${base}/api/process`, { method: 'POST', body: form({ language: 'ta' }, wavLike) });
  const j = await res.json();
  assert.equal(res.status, 200);
  assert.equal(j.transcript, '');
  assert.match(j.notice, /not (connected|transcribed)/i);
});

test('process rejects empty requests and unknown languages', async () => {
  assert.equal((await fetch(`${base}/api/process`, { method: 'POST', body: form({ language: 'en' }) })).status, 400);
  assert.equal((await fetch(`${base}/api/process`, { method: 'POST', body: form({ language: 'xx', transcript: 'a' }) })).status, 400);
});

test('translate is honest about not being connected', async () => {
  const res = await fetch(`${base}/api/translate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipe: { title: 'x' }, targetLanguage: 'ta' }),
  });
  assert.equal(res.status, 501);
  assert.match((await res.json()).error, /Bedrock/);
});
