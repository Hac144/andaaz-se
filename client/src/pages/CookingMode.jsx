import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Mic,
  MicOff,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Timer,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useTimer } from '../hooks/useTimer.js';
import { useSpeechRecognition } from '../hooks/useSpeechRecognition.js';
import { chime, fmtTimer, loadVoices, pickVoice, speak, stopSpeaking, ttsSupported } from '../lib/cooking.js';
import { getRecipe } from '../lib/storage.js';
import { langByCode } from '../lib/languages.js';

export default function CookingMode() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const recipe = getRecipe(id);

  const tr = recipe && params.get('lang') ? recipe.translations?.[params.get('lang')] : null;
  const langCode = tr ? params.get('lang') : recipe?.language || 'en';
  const lang = langByCode(langCode);

  const steps = (recipe?.steps || []).map((s) => ({ ...s, shown: tr?.steps?.find((x) => x.id === s.id)?.text || s.text }));

  const [i, setI] = useState(0);
  const [readAloud, setReadAloud] = useState(false);
  const [listen, setListen] = useState(false);
  const [voice, setVoice] = useState(null);
  const [voiceChecked, setVoiceChecked] = useState(false);
  const [showIng, setShowIng] = useState(false);
  const [heard, setHeard] = useState('');
  const [timerDone, setTimerDone] = useState(false);
  const speakingRef = useRef(false);

  const timer = useTimer(() => {
    chime();
    setTimerDone(true);
    if (readAloudRef.current) speakNow('The timer has finished.');
  });

  const step = steps[i];
  const last = i === steps.length - 1;

  // ---- read aloud --------------------------------------------------------
  const readAloudRef = useRef(false);
  readAloudRef.current = readAloud;

  useEffect(() => {
    let alive = true;
    loadVoices().then((v) => {
      if (!alive) return;
      setVoice(pickVoice(v, lang.speech) || null);
      setVoiceChecked(true);
    });
    return () => {
      alive = false;
      stopSpeaking();
    };
  }, [lang.speech]);

  const speakNow = useCallback(
    (text) => {
      if (!text) return;
      speak(text, voice, lang.speech, {
        onStart: () => (speakingRef.current = true),
        onEnd: () => setTimeout(() => (speakingRef.current = false), 400),
      });
    },
    [voice, lang.speech],
  );

  const readStep = useCallback(
    (n = i) => {
      const s = steps[n];
      if (s) speakNow(`Step ${n + 1}. ${s.shown}`);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [i, speakNow, recipe],
  );

  useEffect(() => {
    if (readAloud && voice) readStep(i);
    if (!readAloud) stopSpeaking();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, readAloud, voice]);

  // ---- navigation --------------------------------------------------------
  const next = useCallback(() => setI((n) => Math.min(steps.length - 1, n + 1)), [steps.length]);
  const prev = useCallback(() => setI((n) => Math.max(0, n - 1)), []);
  const repeat = useCallback(() => {
    if (voice || !ttsSupported()) readStep(i);
    else speakNow(`Step ${i + 1}. ${steps[i]?.shown}`);
  }, [i, readStep, voice, speakNow, steps]);

  const startStepTimer = useCallback(() => {
    if (step?.timerSeconds) {
      setTimerDone(false);
      timer.start(step.timerSeconds);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // ---- voice commands (English words) ------------------------------------
  const handlers = useRef({});
  handlers.current = { next, prev, repeat, startStepTimer, timer, setShowIng };

  const sr = useSpeechRecognition({
    lang: 'en-IN',
    onResult: (text) => {
      if (speakingRef.current) return; // don't react to our own voice
      const t = text.toLowerCase();
      setHeard(t);
      const h = handlers.current;
      if (/\b(next|continue|go on)\b/.test(t)) h.next();
      else if (/\b(back|previous|go back)\b/.test(t)) h.prev();
      else if (/\b(repeat|again|say that)\b/.test(t)) h.repeat();
      else if (/\b(start|set)\b.*\btimer\b|\btimer\b/.test(t)) h.startStepTimer();
      else if (/\b(stop|pause)\b/.test(t)) h.timer.pause();
      else if (/\bingredients?\b/.test(t)) h.setShowIng(true);
      else if (/\b(close|hide)\b/.test(t)) h.setShowIng(false);
    },
  });

  useEffect(() => {
    if (listen) sr.start();
    else sr.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listen]);

  // ---- keep the screen awake while cooking ---------------------------------
  useEffect(() => {
    let lock = null;
    const acquire = async () => {
      try {
        lock = await navigator.wakeLock?.request('screen');
      } catch {
        /* not available */
      }
    };
    acquire();
    const onVis = () => document.visibilityState === 'visible' && acquire();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      lock?.release?.().catch(() => {});
    };
  }, []);

  // keyboard
  useEffect(() => {
    const onKey = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (e.key === 'ArrowRight') next();
      if (e.key === 'ArrowLeft') prev();
      if (e.key.toLowerCase() === 'r') repeat();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [next, prev, repeat]);

  if (!recipe) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center px-6 text-center">
        <h1 className="text-3xl">Recipe not found</h1>
        <Link to="/cookbook" className="btn-primary mt-6">Back to cookbook</Link>
      </div>
    );
  }

  if (!steps.length) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center px-6 text-center">
        <h1 className="text-3xl">No steps to cook from yet</h1>
        <p className="mt-2 max-w-sm text-ink-soft">Open the recipe and add the steps first.</p>
        <Link to={`/recipe/${id}`} className="btn-primary mt-6">Open recipe</Link>
      </div>
    );
  }

  const pct = ((i + 1) / steps.length) * 100;
  const ttsNote = !ttsSupported()
    ? 'Read-aloud is not supported in this browser.'
    : voiceChecked && !voice
      ? `This device has no ${lang.name} voice installed, so read-aloud is off. You can add one in your device’s speech settings.`
      : '';

  return (
    <div className="flex min-h-screen flex-col bg-cream-50">
      {/* top bar */}
      <header className="border-b border-cream-300/60 bg-cream-50/90 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
          <Link to={`/recipe/${id}`} className="btn-ghost !min-h-[40px] !px-3.5" aria-label="Exit cooking mode">
            <ArrowLeft className="h-4 w-4" /> <span className="hidden sm:inline">Exit</span>
          </Link>
          <div className="min-w-0 text-center">
            <p className="truncate font-display text-lg leading-tight">{tr?.title || recipe.title || 'Recipe'}</p>
            <p className="text-xs text-ink-faint">Step {i + 1} of {steps.length}</p>
          </div>
          <button type="button" className="btn-ghost !min-h-[40px] !px-3.5" onClick={() => setShowIng(true)}>
            Ingredients
          </button>
        </div>
        <div className="mx-auto mt-3 h-1.5 max-w-3xl overflow-hidden rounded-full bg-cream-200" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={i + 1}>
          <div className="h-full rounded-full bg-leaf-500 transition-all" style={{ width: `${pct}%` }} />
        </div>
      </header>

      {/* current step */}
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-5 py-6">
        <div className="flex flex-1 flex-col justify-center" aria-live="polite">
          <p className="eyebrow">Step {i + 1}</p>
          <p className="mt-3 font-display text-[1.7rem] font-medium leading-snug sm:text-4xl" lang={lang.code}>
            {step.shown}
          </p>
          {step.note && <p className="mt-3 text-ink-soft">Note: {step.note}</p>}
          {step.timeText && !step.timerSeconds && <p className="mt-3 text-ink-soft">Time given: {step.timeText}</p>}

          {step.timerSeconds ? (
            <button type="button" onClick={startStepTimer} className="btn-soft mt-5 self-start !min-h-[48px]">
              <Timer className="h-5 w-5" /> Start {fmtTimer(step.timerSeconds)} timer
              {step.timeIsRange ? ' (low end of range)' : ''}
            </button>
          ) : null}
        </div>

        {/* timer */}
        {timer.active && (
          <section className={`card mt-4 flex flex-wrap items-center justify-between gap-3 p-4 ${timerDone ? '!border-clay-500 !bg-clay-100' : ''}`} aria-label="Timer">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-ink-faint">{timerDone ? 'Time’s up' : 'Timer'}</p>
              <p className="font-display text-4xl tabular-nums" aria-live="off">{fmtTimer(timer.remaining)}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {timer.remaining > 0 && (
                <button type="button" className="btn-ghost !min-h-[44px]" onClick={timer.running ? timer.pause : timer.resume}>
                  {timer.running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                  {timer.running ? 'Pause' : 'Resume'}
                </button>
              )}
              <button type="button" className="btn-ghost !min-h-[44px]" onClick={() => { setTimerDone(false); timer.addSeconds(60); if (!timer.running && timer.remaining <= 0) timer.start(60); }}>
                <Plus className="h-4 w-4" /> 1 min
              </button>
              <button type="button" className="btn-ghost !min-h-[44px]" onClick={() => { timer.reset(); setTimerDone(false); }}>
                <X className="h-4 w-4" /> Clear
              </button>
            </div>
          </section>
        )}
        {!timer.active && !step.timerSeconds && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-sm text-ink-faint">Quick timer:</span>
            {[1, 5, 10].map((m) => (
              <button key={m} type="button" className="chip bg-cream-200 px-3 py-2 text-ink-soft hover:bg-cream-300" onClick={() => { setTimerDone(false); timer.start(m * 60); }}>
                {m} min
              </button>
            ))}
          </div>
        )}

        {/* assistive toggles */}
        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setReadAloud((v) => !v)}
            disabled={!ttsSupported() || (voiceChecked && !voice)}
            aria-pressed={readAloud}
            className={`btn !min-h-[44px] ${readAloud ? 'bg-leaf-600 text-cream-50' : 'btn-ghost'}`}
          >
            {readAloud ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />} Read aloud
          </button>
          <button
            type="button"
            onClick={() => setListen((v) => !v)}
            disabled={!sr.supported}
            aria-pressed={listen}
            className={`btn !min-h-[44px] ${listen ? 'bg-leaf-600 text-cream-50' : 'btn-ghost'}`}
          >
            {listen ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />} Voice commands
          </button>
        </div>
        <div className="mt-2 min-h-[1.25rem] text-xs text-ink-faint" aria-live="polite">
          {ttsNote && <p>{ttsNote}</p>}
          {!sr.supported && <p>Voice commands are not supported in this browser. The buttons and arrow keys still work.</p>}
          {listen && sr.supported && (
            <p>
              Listening for English commands: <strong>next</strong>, <strong>back</strong>, <strong>repeat</strong>, <strong>timer</strong>, <strong>pause</strong>, <strong>ingredients</strong>
              {heard && <span> · heard “{heard}”</span>}
            </p>
          )}
          {sr.error && <p className="text-clay-600">{sr.error}</p>}
        </div>
      </main>

      {/* big controls */}
      <nav className="border-t border-cream-300/70 bg-cream-50/95 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur" aria-label="Step controls">
        <div className="mx-auto grid max-w-3xl grid-cols-[1fr_auto_1.4fr] gap-3">
          <button type="button" onClick={prev} disabled={i === 0} className="btn-ghost !min-h-[64px] text-base" aria-label="Previous step">
            <ChevronLeft className="h-6 w-6" /> Back
          </button>
          <button type="button" onClick={repeat} className="btn-soft !min-h-[64px] !px-5 text-base" aria-label="Repeat this step aloud">
            <RotateCcw className="h-5 w-5" /> <span className="hidden xs:inline sm:inline">Repeat</span>
          </button>
          {last ? (
            <Link to={`/recipe/${id}`} className="btn-primary !min-h-[64px] text-base">Finish</Link>
          ) : (
            <button type="button" onClick={next} className="btn-primary !min-h-[64px] text-base" aria-label="Next step">
              Next <ChevronRight className="h-6 w-6" />
            </button>
          )}
        </div>
      </nav>

      {/* ingredients sheet */}
      {showIng && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 sm:items-center" role="dialog" aria-modal="true" aria-label="Ingredients" onClick={() => setShowIng(false)}>
          <div className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-cream-50 p-6 shadow-lift sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-2xl">Ingredients</h2>
              <button type="button" className="btn-ghost !min-h-[40px] !px-3" onClick={() => setShowIng(false)} aria-label="Close">
                <X className="h-4 w-4" />
              </button>
            </div>
            {recipe.ingredients.length ? (
              <ul className="divide-y divide-cream-200">
                {recipe.ingredients.map((ing) => {
                  const t = tr?.ingredients?.find((x) => x.id === ing.id);
                  const q = t?.qtyText ?? ing.qtyText;
                  return (
                    <li key={ing.id} className="flex justify-between gap-3 py-2.5">
                      <span className="capitalize">{t?.name || ing.name}</span>
                      <span className={q ? 'font-semibold tabular-nums' : 'text-sm text-saffron-700'}>{q || 'amount not given'}</span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-ink-soft">No ingredients listed.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
