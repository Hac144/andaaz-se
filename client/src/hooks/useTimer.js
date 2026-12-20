import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Countdown timer based on an end timestamp, so it stays accurate even if the
 * tab is throttled in the background.
 */
export function useTimer(onDone) {
  const [total, setTotal] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const [running, setRunning] = useState(false);
  const endRef = useRef(0);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    if (!running) return undefined;
    const tick = () => {
      const left = Math.max(0, Math.round((endRef.current - Date.now()) / 1000));
      setRemaining(left);
      if (left <= 0) {
        setRunning(false);
        doneRef.current?.();
      }
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [running]);

  const start = useCallback((seconds) => {
    endRef.current = Date.now() + seconds * 1000;
    setTotal(seconds);
    setRemaining(seconds);
    setRunning(true);
  }, []);

  const pause = useCallback(() => {
    setRemaining(Math.max(0, Math.round((endRef.current - Date.now()) / 1000)));
    setRunning(false);
  }, []);

  const resume = useCallback(() => {
    setRemaining((r) => {
      endRef.current = Date.now() + r * 1000;
      return r;
    });
    setRunning(true);
  }, []);

  const reset = useCallback(() => {
    setRunning(false);
    setRemaining(0);
    setTotal(0);
  }, []);

  const addSeconds = useCallback((s) => {
    endRef.current += s * 1000;
    setTotal((t) => t + s);
    setRemaining((r) => r + s);
  }, []);

  return { total, remaining, running, active: total > 0, start, pause, resume, reset, addSeconds };
}
