// Transcription takes seconds to minutes, so the API starts a job and the browser polls.
// Jobs live in memory: fine for one server process (demo / single instance). A restart
// loses in-flight jobs; the browser simply shows an error and the user can retry.
// For multi-instance deployment, move this to DynamoDB/SQS (see README: limitations).

import crypto from 'node:crypto';

const TTL_MS = 60 * 60 * 1000;

export function createJobStore() {
  const jobs = new Map();

  const sweep = () => {
    const now = Date.now();
    for (const [id, j] of jobs) if (now - j.updatedAt > TTL_MS) jobs.delete(id);
  };

  return {
    /** @param {() => Promise<object>} work */
    start(work, meta = {}) {
      sweep();
      const id = `job_${crypto.randomBytes(12).toString('hex')}`;
      const job = { id, status: 'processing', startedAt: Date.now(), updatedAt: Date.now(), meta, result: null, error: null };
      jobs.set(id, job);
      work()
        .then((result) => {
          Object.assign(job, { status: 'completed', result, updatedAt: Date.now() });
        })
        .catch((e) => {
          console.error('[job]', id, e?.name, String(e?.message || '').slice(0, 200));
          Object.assign(job, {
            status: 'failed',
            updatedAt: Date.now(),
            error: { status: e?.status || 500, message: e?.status ? e.message : 'Something went wrong while transcribing.' },
          });
        });
      return job;
    },
    get: (id) => jobs.get(id) || null,
    size: () => jobs.size,
    processing: () => [...jobs.values()].filter((j) => j.status === 'processing').length,
  };
}
