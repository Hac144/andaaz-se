import { useCallback, useEffect, useRef, useState } from 'react';

const SR = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

/**
 * Browser speech recognition (Web Speech API).
 *
 * Used for two optional things:
 *   1. Live captions while recording (so the transcript exists without a server).
 *   2. Spoken commands in cooking mode ("next", "repeat", "timer").
 *
 * Honest limits: support differs by browser and language, and in Chrome the audio
 * is processed by the browser vendor's service. It is a convenience, not the
 * production transcription path — that is Amazon Transcribe on the server.
 */
export function useSpeechRecognition({ lang = 'en-IN', continuous = true, onResult } = {}) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState(null);
  const recRef = useRef(null);
  const wantRef = useRef(false);
  const cbRef = useRef(onResult);
  cbRef.current = onResult;

  const supported = !!SR;

  const stop = useCallback(() => {
    wantRef.current = false;
    try {
      recRef.current?.stop();
    } catch {
      /* already stopped */
    }
    setListening(false);
    setInterim('');
  }, []);

  const start = useCallback(() => {
    if (!SR) return false;
    setError(null);
    wantRef.current = true;
    const rec = new SR();
    rec.lang = lang;
    rec.continuous = continuous;
    rec.interimResults = true;
    rec.onresult = (e) => {
      let live = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        const text = res[0].transcript;
        if (res.isFinal) cbRef.current?.(text.trim());
        else live += text;
      }
      setInterim(live);
    };
    rec.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        wantRef.current = false;
        setError('Speech recognition was blocked by the browser.');
      } else if (e.error === 'language-not-supported') {
        wantRef.current = false;
        setError('This browser does not support live captions for that language.');
      } else {
        setError(`Speech recognition: ${e.error}`);
      }
    };
    rec.onend = () => {
      // The browser ends sessions on its own after silence; restart while wanted.
      if (wantRef.current) {
        try {
          rec.start();
          return;
        } catch {
          /* fall through */
        }
      }
      setListening(false);
      setInterim('');
    };
    try {
      rec.start();
      recRef.current = rec;
      setListening(true);
      return true;
    } catch {
      setError('Could not start speech recognition.');
      return false;
    }
  }, [lang, continuous]);

  useEffect(() => () => stop(), [stop]);

  return { supported, listening, interim, error, start, stop };
}
