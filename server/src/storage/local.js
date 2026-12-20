// Local-disk audio storage for DEVELOPMENT.
//
// Storage interface (the future S3 store implements exactly the same shape):
//   save({ id, buffer, ext, mime, meta })  -> record
//   getRecord(id)                           -> record | null
//   openStream(id, { start, end })          -> { stream, record } | null
//   remove(id)                              -> boolean
//
// The original bytes are written once and never modified. Files are named by a
// server-generated id, never by the client's filename, so paths cannot be forged.

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const ID_RE = /^aud_[0-9a-f]{32}$/;
export const isValidAudioId = (id) => typeof id === 'string' && ID_RE.test(id);

export function createLocalStorage({ dir }) {
  const audioPath = (id, ext) => path.join(dir, `${id}.${ext}`);
  const metaPath = (id) => path.join(dir, `${id}.json`);

  async function ensureDir() {
    await fsp.mkdir(dir, { recursive: true });
  }

  return {
    name: 'local',
    // How the file can be reached later; an S3 store would report 's3' + bucket/key here.
    describe: () => ({ kind: 'local-disk', note: 'Temporary development storage on the server machine.' }),

    async save({ id, buffer, ext, mime, meta }) {
      if (!isValidAudioId(id)) throw new Error('Invalid audio id');
      await ensureDir();
      const file = audioPath(id, ext);
      // 'wx' = fail if it exists: an upload can never overwrite an existing original.
      await fsp.writeFile(file, buffer, { flag: 'wx' });
      const record = { ...meta, id, ext, mime, size: buffer.length, storage: 'local' };
      try {
        await fsp.writeFile(metaPath(id), JSON.stringify(record, null, 2), { flag: 'wx' });
      } catch (e) {
        await fsp.rm(file, { force: true }); // no orphaned audio without metadata
        throw e;
      }
      return record;
    },

    async getRecord(id) {
      if (!isValidAudioId(id)) return null;
      try {
        return JSON.parse(await fsp.readFile(metaPath(id), 'utf8'));
      } catch {
        return null;
      }
    },

    async updateRecord(id, patch) {
      const rec = await this.getRecord(id);
      if (!rec) return null;
      const next = { ...rec, ...patch, id: rec.id, ext: rec.ext, size: rec.size, sha256: rec.sha256 };
      await fsp.writeFile(metaPath(id), JSON.stringify(next, null, 2));
      return next;
    },

    async openStream(id, range) {
      const record = await this.getRecord(id);
      if (!record) return null;
      const file = audioPath(id, record.ext);
      try {
        await fsp.access(file);
      } catch {
        return null;
      }
      const opts = range ? { start: range.start, end: range.end } : undefined;
      return { stream: fs.createReadStream(file, opts), record };
    },

    async remove(id) {
      const record = await this.getRecord(id);
      if (!record) return false;
      await fsp.rm(audioPath(id, record.ext), { force: true });
      await fsp.rm(metaPath(id), { force: true });
      return true;
    },

    async list() {
      try {
        const names = (await fsp.readdir(dir)).filter((n) => n.endsWith('.json'));
        return names.length;
      } catch {
        return 0;
      }
    },
  };
}
