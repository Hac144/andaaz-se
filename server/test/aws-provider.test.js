// Tests the AWS provider against FAKE AWS clients (see helpers.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createAwsProvider, friendlyAwsError, transcribeMediaFormat } from '../src/providers/aws.js';
import { awsErr, converseReply, fakeClient, fakeS3, TEST_CFG, wavBytes } from './helpers.js';

const record = { id: `aud_${'a'.repeat(32)}`, ext: 'webm', mime: 'audio/webm', container: 'webm' };
const storageWith = (buf = wavBytes()) => ({ openStream: async () => ({ stream: Readable.from([buf]), record }) });
const sleepFn = async () => {};

function transcribeFake({ polls = ['IN_PROGRESS', 'COMPLETED'], failure, transcript = 'முதலில் எண்ணெய் ஊற்றவும்', s3 } = {}) {
  let n = 0;
  const t = fakeClient((name, input) => {
    if (name === 'StartTranscriptionJobCommand') {
      if (failure?.start) throw failure.start;
      // emulate Transcribe writing its output into our bucket
      s3.objects.set(`${input.OutputBucketName}/${input.OutputKey}`, Buffer.from(JSON.stringify({ results: { transcripts: [{ transcript }] } })));
      return {};
    }
    if (name === 'GetTranscriptionJobCommand') {
      const st = polls[Math.min(n++, polls.length - 1)];
      return { TranscriptionJob: { TranscriptionJobStatus: st, FailureReason: st === 'FAILED' ? 'The audio is too short' : undefined } };
    }
    return {};
  });
  return t;
}

test('Transcribe: uploads audio, starts job with the right language/format, polls, reads transcript, cleans up', async () => {
  const s3 = fakeS3();
  const transcribe = transcribeFake({ s3 });
  const p = createAwsProvider({ clients: { s3, transcribe }, cfg: TEST_CFG, sleepFn });
  const out = await p.transcribeAudio({ record, storage: storageWith(), language: 'ta' });

  assert.equal(out.text, 'முதலில் எண்ணெய் ஊற்றவும்');
  assert.equal(out.source, 'aws-transcribe');
  assert.equal(out.languageCode, 'ta-IN');

  const start = transcribe.calls.find((c) => c.name === 'StartTranscriptionJobCommand').input;
  assert.equal(start.LanguageCode, 'ta-IN');
  assert.equal(start.MediaFormat, 'webm');
  assert.match(start.Media.MediaFileUri, /^s3:\/\/test-bucket\/tmp\/transcribe-in\/aud_/);
  assert.equal(start.OutputBucketName, 'test-bucket');
  assert.equal(transcribe.calls.filter((c) => c.name === 'GetTranscriptionJobCommand').length, 2, 'it polled');

  await new Promise((r) => setImmediate(r));
  assert.equal([...s3.objects.keys()].length, 0, 'temporary audio and transcript removed from S3');
  assert.ok(transcribe.calls.some((c) => c.name === 'DeleteTranscriptionJobCommand'));
  assert.ok(p.status.transcribe.lastOkAt, 'status records a real success');
});

test('Transcribe: every supported language sends its configured code', async () => {
  for (const [lang, code] of Object.entries(TEST_CFG.transcribeCodes)) {
    const s3 = fakeS3();
    const transcribe = transcribeFake({ s3, polls: ['COMPLETED'], transcript: 'x' });
    await createAwsProvider({ clients: { s3, transcribe }, cfg: TEST_CFG, sleepFn }).transcribeAudio({ record, storage: storageWith(), language: lang });
    assert.equal(transcribe.calls[0].input.LanguageCode, code);
  }
});

test('Transcribe: FAILED job returns the reason, not a fake transcript', async () => {
  const s3 = fakeS3();
  const p = createAwsProvider({ clients: { s3, transcribe: transcribeFake({ s3, polls: ['FAILED'] }) }, cfg: TEST_CFG, sleepFn });
  await assert.rejects(p.transcribeAudio({ record, storage: storageWith(), language: 'en' }), (e) => e.status === 422 && /too short/.test(e.message));
  assert.equal(p.status.transcribe.lastError, 'JobFailed');
});

test('Transcribe: language/format rejected by AWS is explained and nothing is invented', async () => {
  const s3 = fakeS3();
  const failure = { start: awsErr('BadRequestException', "The language code is not supported in this region") };
  const p = createAwsProvider({ clients: { s3, transcribe: transcribeFake({ s3, failure }) }, cfg: TEST_CFG, sleepFn });
  await assert.rejects(p.transcribeAudio({ record, storage: storageWith(), language: 'ml' }), (e) => e.status === 502 && /not supported in this region/.test(e.message));
  await new Promise((r) => setImmediate(r));
  assert.equal([...s3.objects.keys()].length, 0, 'temporary audio removed even on failure');
});

test('Transcribe: empty transcript is an error ("no speech"), never an empty success', async () => {
  const s3 = fakeS3();
  const p = createAwsProvider({ clients: { s3, transcribe: transcribeFake({ s3, polls: ['COMPLETED'], transcript: '  ' }) }, cfg: TEST_CFG, sleepFn });
  await assert.rejects(p.transcribeAudio({ record, storage: storageWith(), language: 'en' }), /No speech was detected/);
});

test('Transcribe: times out instead of waiting forever', async () => {
  const s3 = fakeS3();
  const p = createAwsProvider({
    clients: { s3, transcribe: transcribeFake({ s3, polls: ['IN_PROGRESS'] }) },
    cfg: { ...TEST_CFG, transcribeTimeoutMs: 20 },
    sleepFn: () => new Promise((r) => setTimeout(r, 15)),
  });
  await assert.rejects(p.transcribeAudio({ record, storage: storageWith(), language: 'en' }), (e) => e.status === 504);
});

test('Transcribe: unsupported audio format and missing bucket are caught before any AWS call', async () => {
  const s3 = fakeS3();
  const t = transcribeFake({ s3 });
  const p = createAwsProvider({ clients: { s3, transcribe: t }, cfg: TEST_CFG, sleepFn });
  await assert.rejects(p.transcribeAudio({ record: { ...record, ext: 'aac', container: 'aac' }, storage: storageWith(), language: 'en' }), (e) => e.status === 415);
  const noBucket = createAwsProvider({ clients: { s3, transcribe: t }, cfg: { ...TEST_CFG, bucket: '' }, sleepFn });
  await assert.rejects(noBucket.transcribeAudio({ record, storage: storageWith(), language: 'en' }), (e) => e.status === 503 && /S3_BUCKET/.test(e.message));
  assert.equal(t.calls.length, 0);
});

test('media format mapping', () => {
  assert.equal(transcribeMediaFormat({ ext: 'webm', container: 'webm' }), 'webm');
  assert.equal(transcribeMediaFormat({ ext: 'm4a', container: 'mp4' }), 'm4a');
  assert.equal(transcribeMediaFormat({ ext: 'mp4', container: 'mp4' }), 'mp4');
  assert.equal(transcribeMediaFormat({ ext: 'opus', container: 'ogg' }), 'ogg');
  assert.equal(transcribeMediaFormat({ ext: 'aac', container: 'aac' }), null);
});

// ---------------------------------------------------------------- Bedrock ---

const TRANSCRIPT = 'This is my tomato rasam. Heat two spoons of oil. Add mustard seeds. Boil for ten minutes.';
const MODEL_JSON = {
  dishName: 'Tomato Rasam', dishNameSpoken: 'my tomato rasam', ingredients: [
    { name: 'oil', qtyText: '2 spoons', status: 'stated', spoken: 'two spoons of oil', accompaniment: false },
    { name: 'mustard seeds', qtyText: '1 tsp', status: 'stated', spoken: 'one tsp mustard seeds', accompaniment: false }, // invented!
  ],
  steps: [{ text: 'Heat the oil.', timerSeconds: null }, { text: 'Boil for ten minutes.', timerSeconds: 600, timeText: '10 min', timeSpoken: 'ten minutes' }],
  clarifications: [], aiSuggestions: [],
};

test('Bedrock structure: sends Converse request with model id, system prompt and delimited transcript; verifies output', async () => {
  const bedrock = fakeClient(() => converseReply(MODEL_JSON));
  const p = createAwsProvider({ clients: { bedrock }, cfg: TEST_CFG });
  const r = await p.structure({ text: TRANSCRIPT, language: 'en' });

  const sent = bedrock.calls[0].input;
  assert.equal(sent.modelId, 'test-model');
  assert.equal(sent.inferenceConfig.temperature, 0);
  assert.match(sent.system[0].text, /Never invent/i);
  assert.match(sent.messages[0].content[0].text, /<transcript>[\s\S]*tomato rasam[\s\S]*<\/transcript>/);

  assert.equal(r.processor, 'bedrock');
  assert.equal(r.ingredients.find((i) => i.name === 'oil').status, 'stated');
  const seeds = r.ingredients.find((i) => i.name === 'mustard seeds');
  assert.equal(seeds.status, 'missing', 'invented teaspoon was rejected by the verifier');
  assert.ok(p.status.bedrock.lastOkAt);
});

test('Bedrock structure: an unusable first reply is retried once', async () => {
  let n = 0;
  const bedrock = fakeClient(() => (n++ === 0 ? converseReply('Sorry, I cannot do that') : converseReply(MODEL_JSON)));
  const r = await createAwsProvider({ clients: { bedrock }, cfg: TEST_CFG }).structure({ text: TRANSCRIPT, language: 'en' });
  assert.equal(bedrock.calls.length, 2);
  assert.ok(r.steps.length);
});

test('Bedrock structure: two bad replies -> clear 502, nothing invented', async () => {
  const bedrock = fakeClient(() => converseReply('not json'));
  const p = createAwsProvider({ clients: { bedrock }, cfg: TEST_CFG });
  await assert.rejects(p.structure({ text: TRANSCRIPT, language: 'en' }), (e) => e.status === 502 && /could not be used/.test(e.message));
  assert.ok(p.status.bedrock.lastError);
});

test('Bedrock: access denied / unknown model / missing config give actionable messages', async () => {
  const denied = createAwsProvider({ clients: { bedrock: fakeClient(() => { throw awsErr('AccessDeniedException', 'secret arn:aws:iam::123:role/x'); }) }, cfg: TEST_CFG });
  await assert.rejects(denied.structure({ text: TRANSCRIPT, language: 'en' }), (e) => e.status === 502 && /IAM policy/.test(e.message) && !/arn:aws/.test(e.message));
  const noModel = createAwsProvider({ clients: { bedrock: fakeClient(() => converseReply({})) }, cfg: { ...TEST_CFG, bedrockModelId: '' } });
  await assert.rejects(noModel.structure({ text: TRANSCRIPT, language: 'en' }), (e) => e.status === 503 && /BEDROCK_MODEL_ID/.test(e.message));
  const throttled = createAwsProvider({ clients: { bedrock: fakeClient(() => { throw awsErr('ThrottlingException'); }) }, cfg: TEST_CFG });
  await assert.rejects(throttled.structure({ text: TRANSCRIPT, language: 'en' }), (e) => e.status === 429);
});

test('Bedrock: a reply cut off by max_tokens is reported, not parsed', async () => {
  const p = createAwsProvider({ clients: { bedrock: fakeClient(() => converseReply('{"dishName":', 'max_tokens')) }, cfg: TEST_CFG });
  await assert.rejects(p.structure({ text: TRANSCRIPT, language: 'en' }), /cut off/);
});

test('Bedrock translate: verified translation is returned and labelled machine-translated', async () => {
  const recipe = { language: 'en', title: 'Rasam', ingredients: [{ id: 'i1', name: 'oil', qtyText: '2 spoons' }], steps: [{ id: 's1', text: 'Boil for 10 minutes.' }] };
  const reply = { title: 'ரசம்', ingredients: [{ id: 'i1', name: 'எண்ணெய்', qtyText: '2 ஸ்பூன்' }], steps: [{ id: 's1', text: '10 நிமிடம் கொதிக்க விடவும்.' }] };
  const bedrock = fakeClient(() => converseReply(reply));
  const t = await createAwsProvider({ clients: { bedrock }, cfg: TEST_CFG }).translate({ recipe, targetLanguage: 'ta' });
  assert.equal(t.language, 'ta');
  assert.equal(t.machineTranslated, true);
  assert.equal(t.steps[0].id, 's1');
  assert.match(bedrock.calls[0].input.messages[0].content[0].text, /Tamil/);
});

test('Bedrock translate: a translation that changes a quantity is refused (after one retry)', async () => {
  const recipe = { language: 'en', title: 'Rasam', ingredients: [{ id: 'i1', name: 'oil', qtyText: '2 spoons' }], steps: [{ id: 's1', text: 'Boil.' }] };
  const bad = { title: 'ரசம்', ingredients: [{ id: 'i1', name: 'எண்ணெய்', qtyText: '5 ஸ்பூன்' }], steps: [{ id: 's1', text: 'கொதிக்க விடவும்.' }] };
  const bedrock = fakeClient(() => converseReply(bad));
  await assert.rejects(createAwsProvider({ clients: { bedrock }, cfg: TEST_CFG }).translate({ recipe, targetLanguage: 'ta' }), /changed an amount/);
  assert.equal(bedrock.calls.length, 2);
});

test('friendlyAwsError never leaks the raw AWS message', () => {
  const e = friendlyAwsError(awsErr('AccessDeniedException', 'User: arn:aws:iam::999999999999:user/bob is not authorized'), 'X');
  assert.ok(!e.message.includes('999999999999'));
});
