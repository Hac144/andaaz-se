// Client-side audio checks. These give instant, friendly feedback only; the
// server re-checks everything (type, contents and size) and is the real gatekeeper.

export const DEFAULT_MAX_MB = 25;
export const AUDIO_EXT_RE = /\.(mp3|m4a|mp4|wav|webm|ogg|oga|opus|aac|flac)$/i;
export const ACCEPT_ATTR = 'audio/*,.m4a,.mp3,.wav,.webm,.ogg,.opus,.aac,.flac';

/** Returns an error message, or null when the file looks acceptable. */
export function checkAudioFile(file, maxMb = DEFAULT_MAX_MB) {
  if (!file) return 'No file was chosen.';
  if (file.size === 0) return 'That file is empty. Choose a different recording.';
  if (!file.type.startsWith('audio/') && !AUDIO_EXT_RE.test(file.name)) {
    return 'That does not look like an audio file. Choose an MP3, M4A, WAV, WebM, OGG, AAC or FLAC file.';
  }
  if (file.size > maxMb * 1024 * 1024) {
    return `That file is ${(file.size / 1024 / 1024).toFixed(1)} MB, which is over the ${maxMb} MB limit. Choose a shorter recording.`;
  }
  return null;
}

export const fmtBytes = (n) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
