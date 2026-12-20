// Small helpers for cooking mode: read-aloud, a timer chime and a screen wake lock.

export const ttsSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

/** Voices load asynchronously in most browsers. */
export function loadVoices() {
  return new Promise((resolve) => {
    if (!ttsSupported()) return resolve([]);
    const have = window.speechSynthesis.getVoices();
    if (have.length) return resolve(have);
    const done = () => resolve(window.speechSynthesis.getVoices());
    window.speechSynthesis.addEventListener('voiceschanged', done, { once: true });
    setTimeout(done, 1200);
  });
}

/** Best voice for a BCP-47 tag like "ta-IN", or null if this device has none for that language. */
export function pickVoice(voices, tag) {
  const base = tag.split('-')[0].toLowerCase();
  const exact = voices.find((v) => v.lang?.replace('_', '-').toLowerCase() === tag.toLowerCase());
  return exact || voices.find((v) => v.lang?.toLowerCase().startsWith(base)) || null;
}

let current = null;

export function speak(text, voice, tag, { onStart, onEnd } = {}) {
  if (!ttsSupported()) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  if (voice) u.voice = voice;
  u.lang = voice?.lang || tag;
  u.rate = 0.95;
  u.onstart = () => onStart?.();
  u.onend = () => onEnd?.();
  u.onerror = () => onEnd?.();
  current = u; // keep a reference so it is not garbage-collected mid-speech (Chrome quirk)
  window.speechSynthesis.speak(u);
}

export function stopSpeaking() {
  if (ttsSupported()) window.speechSynthesis.cancel();
  current = null;
}

/** A short two-tone chime using WebAudio (no audio file needed). */
export function chime() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    const play = (freq, at, dur) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + at);
      g.gain.exponentialRampToValueAtTime(0.35, ctx.currentTime + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + dur);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + at);
      o.stop(ctx.currentTime + at + dur + 0.05);
    };
    [0, 0.45, 0.9].forEach((t) => {
      play(880, t, 0.35);
      play(1175, t + 0.18, 0.3);
    });
    setTimeout(() => ctx.close().catch(() => {}), 2500);
  } catch {
    /* audio not available */
  }
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
}

export const fmtTimer = (s) => {
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${String(sec).padStart(2, '0')}`;
};
