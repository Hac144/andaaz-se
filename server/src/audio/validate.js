// Audio validation. Three independent checks, because the browser-supplied
// MIME type and filename can both be wrong or forged:
//   1. extension is on the allow-list
//   2. declared MIME type (if any) is an audio/video-container type we accept
//   3. the first bytes of the file really look like an audio container
//
// Returns { ok: true, ext, mime } or { ok: false, status, error }.

export const ALLOWED_EXTENSIONS = ['mp3', 'm4a', 'mp4', 'wav', 'webm', 'ogg', 'oga', 'opus', 'aac', 'flac'];

// Canonical MIME for each extension (used when we store/serve the file).
const MIME_BY_EXT = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  wav: 'audio/wav',
  webm: 'audio/webm',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  aac: 'audio/aac',
  flac: 'audio/flac',
};

// Declared MIME types we accept. video/webm and video/mp4 are included because
// some browsers label audio-only MediaRecorder output that way.
const ACCEPTED_DECLARED = new Set([
  'audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/aac',
  'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave',
  'audio/webm', 'video/webm', 'video/mp4',
  'audio/ogg', 'application/ogg', 'audio/opus',
  'audio/flac', 'audio/x-flac',
  'application/octet-stream', // some browsers send this for .m4a/.opus; bytes are still checked
]);

const MIN_BYTES = 256;

const ascii = (buf, start, end) => buf.subarray(start, end).toString('latin1');

/** What container do the first bytes say this is? Returns a family name or null. */
export function sniffContainer(buf) {
  if (!buf || buf.length < 12) return null;
  if (ascii(buf, 0, 4) === 'RIFF' && ascii(buf, 8, 12) === 'WAVE') return 'wav';
  if (ascii(buf, 0, 4) === 'OggS') return 'ogg';
  if (ascii(buf, 0, 4) === 'fLaC') return 'flac';
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'webm'; // EBML (WebM/Matroska)
  if (ascii(buf, 4, 8) === 'ftyp') return 'mp4'; // MP4 / M4A
  if (ascii(buf, 0, 3) === 'ID3') return 'mp3'; // MP3 with ID3 tag
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) {
    // MPEG audio frame sync. Layer bits 00 = reserved; 0b01 = layer III (mp3). ADTS AAC has layer 00.
    const layer = (buf[1] >> 1) & 0x03;
    return layer === 0 ? 'aac' : 'mp3';
  }
  return null;
}

// Which sniffed container families are acceptable for each extension.
const FAMILIES_BY_EXT = {
  mp3: ['mp3'],
  m4a: ['mp4'],
  mp4: ['mp4'],
  wav: ['wav'],
  webm: ['webm'],
  ogg: ['ogg'],
  oga: ['ogg'],
  opus: ['ogg', 'webm'],
  aac: ['aac', 'mp3'],
  flac: ['flac'],
};

export const extensionOf = (name = '') => {
  const m = /\.([A-Za-z0-9]{1,5})$/.exec(String(name));
  return m ? m[1].toLowerCase() : '';
};

/**
 * @param {{ buffer: Buffer, originalName?: string, declaredMime?: string }} file
 * @param {{ maxBytes: number }} opts
 */
export function validateAudio(file, { maxBytes }) {
  const { buffer, originalName = '', declaredMime = '' } = file;

  if (!buffer || buffer.length === 0) {
    return { ok: false, status: 400, error: 'The audio file is empty.' };
  }
  if (buffer.length > maxBytes) {
    return { ok: false, status: 413, error: `Audio is larger than ${Math.round(maxBytes / 1024 / 1024)} MB.` };
  }
  const sniffed = sniffContainer(buffer);
  let ext = extensionOf(originalName);
  const mime = String(declaredMime).toLowerCase().split(';')[0].trim();

  if (ext && !ALLOWED_EXTENSIONS.includes(ext)) {
    return { ok: false, status: 415, error: `“.${ext}” files are not supported. Use MP3, M4A, WAV, WebM, OGG, AAC or FLAC.` };
  }
  if (mime && !ACCEPTED_DECLARED.has(mime)) {
    return { ok: false, status: 415, error: `The file type “${mime}” is not a supported audio type.` };
  }
  if (buffer.length < MIN_BYTES) {
    return { ok: false, status: 400, error: 'The audio file is too small to be a real recording.' };
  }
  if (!sniffed) {
    return { ok: false, status: 415, error: 'This file does not look like audio. Its contents are not a recognised audio format.' };
  }

  // Recorded blobs have no useful filename; derive the extension from the real bytes.
  if (!ext) {
    ext = { wav: 'wav', ogg: 'ogg', flac: 'flac', webm: 'webm', mp4: 'm4a', mp3: 'mp3', aac: 'aac' }[sniffed];
  }
  if (!FAMILIES_BY_EXT[ext].includes(sniffed)) {
    return { ok: false, status: 415, error: `The file is named “.${ext}” but its contents are a different format. Choose a genuine audio file.` };
  }

  return { ok: true, ext, mime: MIME_BY_EXT[ext], container: sniffed };
}

/** Safe display name: strips paths and control characters, caps the length. Never used as a file path. */
export function safeDisplayName(name = '') {
  const base = String(name).split(/[\\/]/).pop() || '';
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '').trim();
  return cleaned.slice(0, 120) || 'recording';
}
