import { useCallback, useEffect, useRef, useState } from 'react';

// Pick the best container the browser can actually record.
function pickMime() {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
}

const friendlyError = (e) => {
  switch (e?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Microphone permission was blocked. Allow microphone access in your browser’s address bar and try again.';
    case 'NotFoundError':
      return 'No microphone was found on this device.';
    case 'NotReadableError':
      return 'The microphone is being used by another app. Close it and try again.';
    default:
      return e?.message || 'Could not start recording.';
  }
};

/**
 * Microphone recording with a live level meter.
 * status: idle | requesting | recording | stopped
 */
export function useRecorder() {
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState(null);
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0); // 0..1
  const [blob, setBlob] = useState(null);
  const [url, setUrl] = useState(null);

  const recRef = useRef(null);
  const chunksRef = useRef([]);
  const streamRef = useRef(null);
  const ctxRef = useRef(null);
  const rafRef = useRef(0);
  const tickRef = useRef(0);
  const startedAt = useRef(0);

  const supported =
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices?.getUserMedia &&
    typeof MediaRecorder !== 'undefined';

  const cleanupStream = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    clearInterval(tickRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (ctxRef.current) {
      ctxRef.current.close().catch(() => {});
      ctxRef.current = null;
    }
    setLevel(0);
  }, []);

  const start = useCallback(async () => {
    setError(null);
    if (!supported) {
      setError('This browser cannot record audio. Try Chrome, Edge, Safari or Firefox, or upload an audio file instead.');
      return false;
    }
    setStatus('requesting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      streamRef.current = stream;

      const mime = pickMime();
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunksRef.current = [];
      rec.ondataavailable = (e) => e.data.size && chunksRef.current.push(e.data);
      rec.onstop = () => {
        const type = rec.mimeType || mime || 'audio/webm';
        const b = new Blob(chunksRef.current, { type });
        setBlob(b);
        setUrl((old) => {
          if (old) URL.revokeObjectURL(old);
          return URL.createObjectURL(b);
        });
        setStatus('stopped');
        cleanupStream();
      };
      rec.onerror = (e) => {
        setError(friendlyError(e.error));
        setStatus('idle');
        cleanupStream();
      };
      recRef.current = rec;

      // level meter
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        const ctx = new AC();
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        src.connect(analyser);
        const data = new Uint8Array(analyser.fftSize);
        ctxRef.current = ctx;
        const loop = () => {
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) {
            const v = (data[i] - 128) / 128;
            sum += v * v;
          }
          setLevel(Math.min(1, Math.sqrt(sum / data.length) * 3.2));
          rafRef.current = requestAnimationFrame(loop);
        };
        loop();
      } catch {
        /* meter is cosmetic; recording still works */
      }

      rec.start(250);
      startedAt.current = Date.now();
      setSeconds(0);
      tickRef.current = setInterval(() => setSeconds(Math.floor((Date.now() - startedAt.current) / 1000)), 250);
      setStatus('recording');
      return true;
    } catch (e) {
      setError(friendlyError(e));
      setStatus('idle');
      cleanupStream();
      return false;
    }
  }, [supported, cleanupStream]);

  const stop = useCallback(() => {
    const rec = recRef.current;
    if (rec && rec.state !== 'inactive') rec.stop();
  }, []);

  const reset = useCallback(() => {
    setBlob(null);
    setUrl((old) => {
      if (old) URL.revokeObjectURL(old);
      return null;
    });
    setSeconds(0);
    setError(null);
    setStatus('idle');
  }, []);

  /** Use an uploaded file in place of a recording. */
  const loadFile = useCallback((file) => {
    setError(null);
    setBlob(file);
    setUrl((old) => {
      if (old) URL.revokeObjectURL(old);
      return URL.createObjectURL(file);
    });
    setStatus('stopped');
  }, []);

  useEffect(
    () => () => {
      const rec = recRef.current;
      if (rec && rec.state !== 'inactive') {
        rec.onstop = null;
        rec.stop();
      }
      cleanupStream();
    },
    [cleanupStream],
  );

  return { supported, status, error, seconds, level, blob, url, start, stop, reset, loadFile };
}

export const fmtClock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
