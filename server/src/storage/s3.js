// Amazon S3 audio storage. Same interface as storage/local.js:
//   save / getRecord / updateRecord / openStream / remove / list
//
// Layout in the bucket (private; never public):
//   audio/<id>.<ext>   the original recording, byte-for-byte
//   audio/<id>.json    its metadata
//
// Credentials come from the AWS credential chain, never from this repo.

import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { config } from '../config.js';
import { isValidAudioId } from './local.js';
import { HttpError } from '../httpError.js';

const isMissing = (e) => e?.name === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404;

export function createS3Storage({ client, bucket = config.aws.bucket, region = config.aws.region } = {}) {
  let c = client;
  const s3 = () => (c ||= new S3Client({ region }));
  const need = () => {
    if (!bucket) throw new HttpError(503, 'Amazon S3 storage needs S3_BUCKET in server/.env (see docs/AWS_SETUP.md).');
  };
  const audioKey = (id, ext) => `audio/${id}.${ext}`;
  const metaKey = (id) => `audio/${id}.json`;

  const store = {
    name: 's3',
    describe: () => ({ kind: 's3', note: `Private S3 bucket (${bucket || 'not set'}).` }),

    async save({ id, buffer, ext, mime, meta }) {
      need();
      if (!isValidAudioId(id)) throw new Error('Invalid audio id');
      const record = { ...meta, id, ext, mime, size: buffer.length, storage: 's3' };
      await s3().send(new PutObjectCommand({ Bucket: bucket, Key: audioKey(id, ext), Body: buffer, ContentType: mime }));
      try {
        await s3().send(
          new PutObjectCommand({ Bucket: bucket, Key: metaKey(id), Body: JSON.stringify(record), ContentType: 'application/json' }),
        );
      } catch (e) {
        await s3().send(new DeleteObjectCommand({ Bucket: bucket, Key: audioKey(id, ext) })).catch(() => {});
        throw e;
      }
      return record;
    },

    async getRecord(id) {
      need();
      if (!isValidAudioId(id)) return null;
      try {
        const r = await s3().send(new GetObjectCommand({ Bucket: bucket, Key: metaKey(id) }));
        return JSON.parse(await r.Body.transformToString());
      } catch (e) {
        if (isMissing(e)) return null;
        throw e;
      }
    },

    async updateRecord(id, patch) {
      const rec = await this.getRecord(id);
      if (!rec) return null;
      const next = { ...rec, ...patch, id: rec.id, ext: rec.ext, size: rec.size, sha256: rec.sha256 };
      await s3().send(new PutObjectCommand({ Bucket: bucket, Key: metaKey(id), Body: JSON.stringify(next), ContentType: 'application/json' }));
      return next;
    },

    async openStream(id, range) {
      const record = await this.getRecord(id);
      if (!record) return null;
      try {
        const r = await s3().send(
          new GetObjectCommand({
            Bucket: bucket,
            Key: audioKey(id, record.ext),
            ...(range ? { Range: `bytes=${range.start}-${range.end}` } : {}),
          }),
        );
        return { stream: r.Body, record };
      } catch (e) {
        if (isMissing(e)) return null;
        throw e;
      }
    },

    async remove(id) {
      const record = await this.getRecord(id);
      if (!record) return false;
      await s3().send(new DeleteObjectCommand({ Bucket: bucket, Key: audioKey(id, record.ext) }));
      await s3().send(new DeleteObjectCommand({ Bucket: bucket, Key: metaKey(id) }));
      return true;
    },

    async list() {
      need();
      const r = await s3().send(new ListObjectsV2Command({ Bucket: bucket, Prefix: 'audio/' }));
      return (r.Contents || []).filter((o) => o.Key.endsWith('.json')).length;
    },
  };
  return store;
}

export const s3Storage = createS3Storage();
