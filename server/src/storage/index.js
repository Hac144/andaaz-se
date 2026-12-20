import { config } from '../config.js';
import { createLocalStorage } from './local.js';
import { createS3Storage } from './s3.js';

export function getStorage(name = config.storage, opts = {}) {
  if (name === 's3') return createS3Storage(opts);
  return createLocalStorage({ dir: opts.dir || config.uploadDir });
}
