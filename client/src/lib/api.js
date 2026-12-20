// The ONLY place the frontend talks to the backend. No AWS SDK and no secrets
// live in the browser: the browser calls our Express server, and the server
// (not the browser) calls Amazon Transcribe / Bedrock / S3 / DynamoDB.
//
// If the server is not running, the app still works in "local mode".

import { parseRecipe } from './recipeParser.js';

const BASE = import.meta.env.VITE_API_BASE || '/api';

async function request(path, options = {}, timeoutMs = 60000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}${path}`, { ...options, signal: ctrl.signal });
    let body = null;
    try {
      body = await res.json();
    } catch {
      /* non-JSON */
    }
    if (!res.ok) {
      const err = new Error(body?.error || `Server error (${res.status})`);
      err.status = res.status;
      err.body = body;
      throw err;
    }
    return body;
  } finally {
    clearTimeout(t);
  }
}

/** Ask the server what it can do. Returns null when the server is unreachable. */
export async function getStatus() {
  try {
    return await request('/health', {}, 3500);
  } catch {
    return null;
  }
}

/**
 * Turn a recording into a structured recipe.
 *
 * Audio is sent here only when it was not already uploaded through uploadAudio().
 * @param {{audio?: Blob, transcript?: string, language: string, transcriptSource?: string}} input
 * @returns {{recipe, transcript, transcriptSource, processor, notice?}}
 */
export async function processRecording({ audio, transcript, language, transcriptSource }) {
  let server = null;
  let serverError = null;

  // Nothing to send (for example the audio is stored but has no words yet): don't ask the server.
  if (!transcript?.trim() && !audio) {
    return { recipe: parseRecipe('', { language }), transcript: '', transcriptSource: 'none', processor: null, notice: null };
  }

  try {
    const form = new FormData();
    form.append('language', language);
    if (transcript) form.append('transcript', transcript);
    if (transcriptSource) form.append('transcriptSource', transcriptSource);
    if (audio) form.append('audio', audio, audio.name || 'recording.webm');
    server = await request('/process', { method: 'POST', body: form }, 120000);
  } catch (e) {
    serverError = e;
  }

  // The server may return a finished recipe (Bedrock) or just a transcript (mock/Transcribe-only).
  const text = (server?.transcript ?? transcript ?? '').trim();
  const source = server?.transcriptSource || transcriptSource || (text ? 'typed' : 'none');

  if (server?.recipe) {
    return {
      recipe: server.recipe,
      transcript: text,
      transcriptSource: source,
      processor: server.processor || 'server',
      notice: server.notice || null,
    };
  }

  const recipe = parseRecipe(text, { language });
  let notice = server?.notice || null;
  if (server?.structureError) {
    // Be explicit that this draft is NOT AI output.
    notice = `${server.structureError} A basic draft was made on this device with simple rules instead (not AI), so please check it carefully.`;
  } else if (serverError && !text) {
    notice = 'The server is not reachable, so audio could not be transcribed. Type or paste what was said below.';
  } else if (serverError) {
    notice = `The server could not be reached, so this basic draft was made on this device with simple rules (not AI). ${serverError.message}`;
  }
  return { recipe, transcript: text, transcriptSource: source, processor: recipe.processor, notice };
}

// ----------------------------------------------------------------- audio ----

/** URL that streams a stored original recording from the server. */
export const audioFileUrl = (id) => `${BASE}/audio/${encodeURIComponent(id)}/file`;

/**
 * Upload the original audio (a recording or a chosen file) to the server.
 * Uses XMLHttpRequest because fetch cannot report upload progress.
 *
 * @param {{blob: Blob, language: string, source: 'recording'|'upload', durationSeconds?: number|null,
 *          fileName?: string, onProgress?: (fraction:number)=>void, signal?: AbortSignal}} input
 * @returns {Promise<object>} the server's audio info (id, size, sha256, transcription.status ...)
 */
export function uploadAudio({ blob, language, source, durationSeconds, fileName, onProgress, signal }) {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('language', language);
    form.append('source', source);
    if (durationSeconds != null) form.append('durationSeconds', String(durationSeconds));
    form.append('audio', blob, fileName || blob.name || 'recording');

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${BASE}/audio`);
    xhr.timeout = 180000;
    xhr.responseType = 'json';

    const fail = (message, status = 0) => {
      const err = new Error(message);
      err.status = status;
      reject(err);
    };

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      const body = xhr.response;
      if (xhr.status >= 200 && xhr.status < 300 && body?.audio) return resolve(body.audio);
      if (body?.error) return fail(body.error, xhr.status);
      // An empty 5xx means no real API answered (server down or proxy cannot reach it).
      if (xhr.status >= 500) return fail('Could not reach the server. Check that it is running, then try again.', xhr.status);
      fail(`The server could not store the audio (error ${xhr.status}).`, xhr.status);
    };
    xhr.onerror = () => fail('Could not reach the server. Check that it is running, then try again.');
    xhr.ontimeout = () => fail('The upload took too long and was stopped. Try again, or use a shorter recording.');
    xhr.onabort = () => {
      const err = new Error('Upload cancelled.');
      err.cancelled = true;
      reject(err);
    };
    if (signal) {
      if (signal.aborted) return xhr.abort();
      signal.addEventListener('abort', () => xhr.abort(), { once: true });
    }
    xhr.send(form);
  });
}

/** Remove a stored recording from the server. Never throws: cleanup is best-effort. */
export async function deleteServerAudio(id) {
  try {
    await request(`/audio/${encodeURIComponent(id)}`, { method: 'DELETE' }, 8000);
    return true;
  } catch {
    return false;
  }
}

// ------------------------------------------------------- transcription ----

const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        const e = new Error('Cancelled.');
        e.cancelled = true;
        reject(e);
      },
      { once: true },
    );
  });

/**
 * Transcribe an already-uploaded recording with Amazon Transcribe (on the server).
 * Starts a job, then polls until it completes or fails.
 * @returns {Promise<{transcript: string, transcriptSource: string, languageCode?: string, cached?: boolean}>}
 */
export async function transcribeAudio({ audioId, language, signal, onTick, pollMs = 2000, maxWaitMs = 12 * 60 * 1000 }) {
  const start = await request(
    '/transcribe',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ audioId, language }), signal },
    20000,
  );
  if (start.status === 'completed') return start;

  const t0 = Date.now();
  for (;;) {
    await sleep(pollMs, signal);
    const j = await request(`/transcribe/${encodeURIComponent(start.jobId)}`, { signal }, 20000);
    if (j.status === 'completed') return j;
    if (j.status === 'failed') {
      const err = new Error(j.error || 'Transcription failed.');
      err.status = j.httpStatus || 500;
      throw err;
    }
    onTick?.(Math.round((Date.now() - t0) / 1000));
    if (Date.now() - t0 > maxWaitMs) throw new Error('Transcription is taking too long. Try a shorter recording.');
  }
}

// ----------------------------------------------------- saved recipes -------

/** The server's copy of the cookbook. Returns null when the server is unreachable. */
export async function fetchServerRecipes() {
  try {
    return await request('/recipes', {}, 8000);
  } catch {
    return null;
  }
}

export async function putServerRecipe(recipe) {
  return request(
    `/recipes/${encodeURIComponent(recipe.id)}`,
    { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(recipe) },
    15000,
  );
}

export async function deleteServerRecipe(id) {
  try {
    await request(`/recipes/${encodeURIComponent(id)}`, { method: 'DELETE' }, 8000);
    return true;
  } catch {
    return false;
  }
}

/** Translation needs Amazon Bedrock on the server. Never faked locally. */
export async function translateRecipe(recipe, targetLanguage) {
  return request(
    '/translate',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipe, targetLanguage }),
    },
    90000,
  );
}
