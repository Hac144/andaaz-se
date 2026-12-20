import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { mockProvider } from '../src/providers/mock.js';
import { createLocalStorage } from '../src/storage/local.js';
import { sniffContainer } from '../src/audio/validate.js';

// Minimal byte patterns that carry each container's real signature, padded so
// they pass the size floor. They are not playable audio; validation is about type/size.
const pad = (head, n = 2048) => {
  const b = Buffer.alloc(n, 7);
  Buffer.from(head, 'latin1').copy(b, 0);
  return b;
};
const FILES = {
  wav: pad('RIFF\x00\x10\x00\x00WAVEfmt '),
  ogg: pad('OggS\x00\x02'),
  flac: pad('fLaC\x00\x00\x00\x22'),
  webm: Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(2048, 3)]),
  m4a: Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypM4A '), Buffer.alloc(2048, 5)]),
  mp3: pad('ID3\x04\x00\x00'),
};

let server, base, dir, storage;

test.before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'andaaz-test-'));
  storage = createLocalStorage({ dir });
  await new Promise((resolve) => {
    server = createApp({ provider: mockProvider, storage }).listen(0, () => {
      base = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});
test.after(() => {
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const post = (buf, { name = 'a.wav', type = 'audio/wav', fields = {}, field = 'audio' } = {}) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  if (buf) f.append(field, new Blob([buf], { type }), name);
  return fetch(`${base}/api/audio`, { method: 'POST', body: f });
};

test('sniffContainer recognises each format and rejects text', () => {
  for (const [k, v] of Object.entries(FILES)) assert.equal(sniffContainer(v), k === 'm4a' ? 'mp4' : k, k);
  assert.equal(sniffContainer(Buffer.from('hello world, this is plain text')), null);
});

test('uploads every supported format and returns honest info', async () => {
  const cases = [
    ['wav', 'a.wav', 'audio/wav'],
    ['ogg', 'a.ogg', 'audio/ogg'],
    ['flac', 'a.flac', 'audio/flac'],
    ['webm', 'a.webm', 'audio/webm'],
    ['m4a', 'a.m4a', 'audio/mp4'],
    ['mp3', 'a.mp3', 'audio/mpeg'],
  ];
  for (const [k, name, type] of cases) {
    const res = await post(FILES[k], { name, type, fields: { language: 'ta', source: 'upload' } });
    const j = await res.json();
    assert.equal(res.status, 201, `${k}: ${JSON.stringify(j)}`);
    assert.match(j.audio.id, /^aud_[0-9a-f]{32}$/);
    assert.equal(j.audio.size, FILES[k].length);
    assert.equal(j.audio.language, 'ta');
    assert.equal(j.audio.transcription.status, 'pending');
    assert.equal(j.audio.path, undefined, 'must not leak server paths');
    assert.equal(JSON.stringify(j).includes(dir), false);
  }
});

test('recorded blob with no filename extension is accepted, type taken from the bytes', async () => {
  const res = await post(FILES.webm, { name: 'blob', type: 'audio/webm;codecs=opus', fields: { source: 'recording', durationSeconds: '42' } });
  const j = await res.json();
  assert.equal(res.status, 201);
  assert.equal(j.audio.source, 'recording');
  assert.equal(j.audio.durationSeconds, 42);
  assert.equal(j.audio.mime, 'audio/webm');
});

test('original bytes are preserved exactly and served back with Range support', async () => {
  const j = await (await post(FILES.wav, { fields: { language: 'en' } })).json();
  const sha = crypto.createHash('sha256').update(FILES.wav).digest('hex');
  assert.equal(j.audio.sha256, sha);

  const full = await fetch(`${base}${j.audio.url}`);
  assert.equal(full.status, 200);
  assert.equal(full.headers.get('content-type'), 'audio/wav');
  assert.equal(full.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await full.arrayBuffer()), FILES.wav);

  const part = await fetch(`${base}${j.audio.url}`, { headers: { Range: 'bytes=10-19' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), `bytes 10-19/${FILES.wav.length}`);
  assert.deepEqual(Buffer.from(await part.arrayBuffer()), FILES.wav.subarray(10, 20));

  const bad = await fetch(`${base}${j.audio.url}`, { headers: { Range: 'bytes=99999-' } });
  assert.equal(bad.status, 416);

  const meta = await (await fetch(`${base}/api/audio/${j.audio.id}`)).json();
  assert.equal(meta.audio.id, j.audio.id);
});

test('rejects non-audio, spoofed, empty, tiny and wrongly-named files', async () => {
  const text = Buffer.alloc(4096, 'hello ');
  let r = await post(text, { name: 'notes.txt', type: 'text/plain' });
  assert.equal(r.status, 415);

  r = await post(text, { name: 'fake.mp3', type: 'audio/mpeg' }); // looks like audio, is text
  assert.equal(r.status, 415);
  assert.match((await r.json()).error, /does not look like audio/i);

  r = await post(FILES.wav, { name: 'song.mp3', type: 'audio/mpeg' }); // wav bytes named mp3
  assert.equal(r.status, 415);
  assert.match((await r.json()).error, /different format/i);

  r = await post(FILES.wav, { name: 'x.exe', type: 'application/x-msdownload' });
  assert.equal(r.status, 415);

  r = await post(Buffer.alloc(0), { name: 'empty.wav' });
  assert.equal(r.status, 400);

  r = await post(Buffer.from('RIFF....WAVE'), { name: 'tiny.wav' });
  assert.equal(r.status, 400);
});

test('rejects missing file, wrong field name, bad language', async () => {
  let r = await post(null);
  assert.equal(r.status, 400);
  r = await post(FILES.wav, { field: 'file' });
  assert.equal(r.status, 400);
  r = await post(FILES.wav, { fields: { language: 'xx' } });
  assert.equal(r.status, 400);
});

test('rejects files over the size limit with 413', async () => {
  const big = Buffer.alloc(26 * 1024 * 1024, 1);
  FILES.wav.copy(big, 0);
  const r = await post(big);
  assert.equal(r.status, 413);
  assert.match((await r.json()).error, /25 MB/);
});

test('unknown / malicious ids are 404 and cannot reach other files', async () => {
  for (const id of ['aud_nope', '..%2F..%2Fetc%2Fpasswd', 'aud_' + '0'.repeat(32)]) {
    assert.equal((await fetch(`${base}/api/audio/${id}`)).status, 404, id);
    assert.equal((await fetch(`${base}/api/audio/${id}/file`)).status, 404, id);
  }
});

test('delete removes audio and metadata', async () => {
  const j = await (await post(FILES.ogg, { name: 'a.ogg', type: 'audio/ogg' })).json();
  const d = await fetch(`${base}/api/audio/${j.audio.id}`, { method: 'DELETE' });
  assert.equal(d.status, 200);
  assert.equal((await fetch(`${base}${j.audio.url}`)).status, 404);
  assert.equal(fs.readdirSync(dir).some((n) => n.startsWith(j.audio.id)), false);
});

test('health advertises upload support and local storage, still no fake transcription', async () => {
  const j = await (await fetch(`${base}/api/health`)).json();
  assert.equal(j.features.audioUpload, true);
  assert.equal(j.features.audioStorage, 'local');
  assert.equal(j.features.transcribe, false);
});

test('/api/process now validates audio too', async () => {
  const f = new FormData();
  f.append('language', 'en');
  f.append('audio', new Blob([Buffer.alloc(4096, 'x')], { type: 'audio/webm' }), 'a.webm');
  const r = await fetch(`${base}/api/process`, { method: 'POST', body: f });
  assert.equal(r.status, 415);
});

test('malformed JSON gives a clean 400', async () => {
  const r = await fetch(`${base}/api/translate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
  assert.equal(r.status, 400);
});

test('a tiny text file is reported as unsupported type, not as "too small"', async () => {
  const r = await post(Buffer.from('just some text'), { name: 'notes.txt', type: 'text/plain' });
  assert.equal(r.status, 415);
  assert.match((await r.json()).error, /\.txt/);
});
