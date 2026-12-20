// TEST HELPERS ONLY. These are FAKE AWS clients. Tests using them prove that OUR code
// builds the right requests and handles the replies; they do NOT prove real AWS works.
import { Readable } from 'node:stream';

export const fakeClient = (handler) => {
  const calls = [];
  return {
    calls,
    async send(cmd) {
      const name = cmd.constructor.name;
      calls.push({ name, input: cmd.input });
      return handler(name, cmd.input, calls);
    },
  };
};

export const awsErr = (name, message = name) => Object.assign(new Error(message), { name });

export const bodyOf = (text) => ({ transformToString: async () => text, [Symbol.asyncIterator]: Readable.from([Buffer.from(text)])[Symbol.asyncIterator].bind(Readable.from([Buffer.from(text)])) });

/** An in-memory S3 that supports Put/Get/Delete. */
export function fakeS3() {
  const objects = new Map();
  const c = fakeClient((name, input) => {
    const k = `${input.Bucket}/${input.Key}`;
    if (name === 'PutObjectCommand') { objects.set(k, Buffer.from(input.Body)); return {}; }
    if (name === 'DeleteObjectCommand') { objects.delete(k); return {}; }
    if (name === 'GetObjectCommand') {
      if (!objects.has(k)) throw awsErr('NoSuchKey');
      let buf = objects.get(k);
      if (input.Range) { const [s, e] = input.Range.replace('bytes=', '').split('-').map(Number); buf = buf.subarray(s, e + 1); }
      return { Body: Object.assign(Readable.from([buf]), { transformToString: async () => buf.toString('utf8') }) };
    }
    if (name === 'ListObjectsV2Command') return { Contents: [...objects.keys()].map((Key) => ({ Key: Key.split('/').slice(1).join('/') })) };
    throw new Error(`unexpected ${name}`);
  });
  c.objects = objects;
  return c;
}

export const wavBytes = () => {
  const b = Buffer.alloc(4096, 3);
  Buffer.from('RIFF\x00\x10\x00\x00WAVEfmt ', 'latin1').copy(b, 0);
  return b;
};

export const TEST_CFG = {
  region: 'ap-south-1', bedrockRegion: 'ap-south-1', bucket: 'test-bucket', table: 'T', bedrockModelId: 'test-model',
  transcribePollMs: 1, transcribeTimeoutMs: 2000,
  transcribeCodes: { en: 'en-IN', ta: 'ta-IN', hi: 'hi-IN', te: 'te-IN', ml: 'ml-IN' },
};

export const converseReply = (obj, stopReason = 'end_turn') => ({
  stopReason,
  output: { message: { content: [{ text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] } },
});
