import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, RotateCcw, Sparkles, Upload, Wand2 } from 'lucide-react';
import LanguageSelect from '../components/LanguageSelect.jsx';
import MicButton from '../components/MicButton.jsx';
import { Notice } from '../components/Badges.jsx';
import { useRecorder, fmtClock } from '../hooks/useRecorder.js';
import { useSpeechRecognition } from '../hooks/useSpeechRecognition.js';
import { deleteServerAudio, getStatus, processRecording, transcribeAudio, translateRecipe, uploadAudio } from '../lib/api.js';
import { ACCEPT_ATTR, checkAudioFile } from '../lib/audioRules.js';
import AudioUploadStatus from '../components/AudioUploadStatus.jsx';
import TranscriptionStatus from '../components/TranscriptionStatus.jsx';
import { LANGUAGES, langByCode } from '../lib/languages.js';
import { putAudio, saveRecipe } from '../lib/storage.js';
import { buildRecipe } from '../lib/recipeFactory.js';
import { SAMPLE_TRANSCRIPT } from '../data/sample.js';

function Step({ n, title, children }) {
  return (
    <section className="card p-5 sm:p-7">
      <div className="mb-4 flex items-center gap-3">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-leaf-600 text-xs font-bold text-cream-50">{n}</span>
        <h2 className="text-xl">{title}</h2>
      </div>
      {children}
    </section>
  );
}

export default function Record() {
  const navigate = useNavigate();
  const rec = useRecorder();
  const fileRef = useRef(null);

  const [language, setLanguage] = useState('en');
  const [contributor, setContributor] = useState('');
  const [transcript, setTranscript] = useState('');
  const [source, setSource] = useState('typed');
  const [liveCaptions, setLiveCaptions] = useState(true);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null); // {tone, text}
  const [server, setServer] = useState(undefined);
  const [up, setUp] = useState({ status: 'idle' }); // server copy of the original audio
  const [fromFile, setFromFile] = useState(false);
  const [tx, setTx] = useState({ status: 'idle' }); // speech-to-text state
  const [originalTranscript, setOriginalTranscript] = useState(''); // the machine transcript, never edited
  const [outputLang, setOutputLang] = useState(() => {
    try {
      return localStorage.getItem('andaazse.outputLang') || '';
    } catch {
      return '';
    }
  }); // '' = same as spoken
  const [busyLabel, setBusyLabel] = useState('Creating recipe…');
  const txAbort = useRef(null);
  const autoRan = useRef(null);
  const transcriptRef = useRef('');
  const sourceRef = useRef('typed');
  const uploadedFor = useRef(null); // the blob we already uploaded (or tried to)
  const abortRef = useRef(null);
  const keepServerAudio = useRef(false); // true once a recipe owns the server copy
  const upRef = useRef(up);
  upRef.current = up;

  const lang = langByCode(language);
  transcriptRef.current = transcript;
  sourceRef.current = source;
  const maxMb = server?.features?.maxUploadMb || 25;

  useEffect(() => {
    let alive = true;
    getStatus().then((s) => alive && setServer(s));
    return () => {
      alive = false;
    };
  }, []);

  const sr = useSpeechRecognition({
    lang: lang.speech,
    onResult: (text) => {
      if (!text) return;
      setTranscript((prev) => (prev ? `${prev} ${text}` : text));
      setSource('browser-captions');
    },
  });

  const runUpload = useCallback(
    async (blob) => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setUp({ status: 'uploading', progress: 0 });
      try {
        const info = await uploadAudio({
          blob,
          language,
          source: fromFile ? 'upload' : 'recording',
          durationSeconds: fromFile ? null : rec.seconds || null,
          fileName: fromFile ? fileName : undefined,
          signal: ctrl.signal,
          onProgress: (f) => setUp((u) => (u.status === 'uploading' ? { ...u, progress: f } : u)),
        });
        if (!ctrl.signal.aborted) setUp({ status: 'done', info });
        else deleteServerAudio(info.id);
      } catch (e) {
        if (e.cancelled) return;
        const rejected = e.status >= 400 && e.status < 500; // the server looked at it and said no: retrying cannot help
        if (rejected && fromFile) {
          // A chosen file the server refused is not an original worth keeping: clear it and say why.
          uploadedFor.current = null;
          rec.reset();
          setFileName('');
          setFromFile(false);
          setUp({ status: 'idle' });
          setMessage({ tone: 'error', text: e.message });
          return;
        }
        setUp({ status: 'error', error: e.message, retryable: !rejected });
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [language, fromFile, fileName, rec.seconds],
  );

  // When a recording finishes (or a file is chosen) save the original to the server.
  useEffect(() => {
    if (!rec.blob || rec.status !== 'stopped' || server === undefined) return;
    if (uploadedFor.current === rec.blob) return;
    uploadedFor.current = rec.blob;
    if (!server?.features?.audioUpload) {
      setUp({ status: 'offline' });
      return;
    }
    runUpload(rec.blob);
  }, [rec.blob, rec.status, server, runUpload]);

  // Leaving the page without creating a recipe: do not leave an orphan on the server.
  useEffect(
    () => () => {
      abortRef.current?.abort();
      const cur = upRef.current;
      if (cur.status === 'done' && !keepServerAudio.current) deleteServerAudio(cur.info.id);
    },
    [],
  );

  const discardServerCopy = () => {
    txAbort.current?.abort();
    autoRan.current = null;
    setTx({ status: 'idle' });
    setOriginalTranscript('');
    abortRef.current?.abort();
    if (up.status === 'done') deleteServerAudio(up.info.id);
    uploadedFor.current = null;
    setUp({ status: 'idle' });
  };

  const serverTranscribes = !!server?.features?.transcribe;
  const statuses =
    server?.mode === 'aws' && server?.languages
      ? Object.fromEntries(Object.entries(server.languages).map(([k, v]) => [k, v.transcribe]))
      : null;

  const runTranscription = useCallback(async () => {
    if (upRef.current.status !== 'done') return;
    txAbort.current?.abort();
    const ctrl = new AbortController();
    txAbort.current = ctrl;
    setTx({ status: 'running', seconds: 0 });
    try {
      const out = await transcribeAudio({
        audioId: upRef.current.info.id,
        language,
        signal: ctrl.signal,
        onTick: (seconds) => setTx((t) => (t.status === 'running' ? { ...t, seconds } : t)),
      });
      if (ctrl.signal.aborted) return;
      setOriginalTranscript(out.transcript);
      const mine = transcriptRef.current.trim();
      // Prefer Amazon Transcribe over browser captions or an empty box; never overwrite what the person typed.
      const replace = !mine || sourceRef.current === 'browser-captions';
      if (replace) {
        setTranscript(out.transcript);
        setSource('aws-transcribe');
      }
      setTx({ status: 'done', languageCode: out.languageCode, cached: !!out.cached, offerReplace: !replace });
    } catch (e) {
      if (e.cancelled || ctrl.signal.aborted) return;
      setTx({ status: 'error', message: e.message });
    }
  }, [language]);

  // As soon as the original is safely uploaded, transcribe it (once per upload).
  useEffect(() => {
    if (up.status !== 'done' || !serverTranscribes) return;
    if (autoRan.current === up.info.id) return;
    autoRan.current = up.info.id;
    runTranscription();
  }, [up, serverTranscribes, runTranscription]);

  useEffect(() => () => txAbort.current?.abort(), []);

  const transcribing = tx.status === 'running';
  const recording = rec.status === 'recording';
  const hasAudio = !!rec.blob;
  const uploading = up.status === 'uploading';

  const handleStart = async () => {
    setMessage(null);
    if (hasAudio) {
      discardServerCopy();
      rec.reset();
      setFileName('');
    }
    setFromFile(false);
    const ok = await rec.start();
    if (ok && liveCaptions && sr.supported) sr.start();
  };

  const handleStop = () => {
    rec.stop();
    sr.stop();
  };

  const handleReset = () => {
    discardServerCopy();
    setFromFile(false);
    rec.reset();
    sr.stop();
    setFileName('');
    setMessage(null);
  };

  const handleFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const problem = checkAudioFile(file, maxMb);
    if (problem) {
      setMessage({ tone: 'error', text: problem });
      return;
    }
    setMessage(null);
    discardServerCopy();
    setFromFile(true);
    setFileName(file.name);
    rec.loadFile(file);
  };

  const useSample = () => {
    setTranscript(SAMPLE_TRANSCRIPT);
    setSource('sample');
    setLanguage('en');
    setMessage({ tone: 'info', text: 'Sample text loaded so you can try the flow. It is not a real recording.' });
  };

  const canCreate = (hasAudio || transcript.trim()) && !busy && !recording && !uploading && !transcribing;

  const handleCreate = async () => {
    setBusyLabel('Creating recipe…');
    setBusy(true);
    setMessage(null);
    try {
      const result = await processRecording({
        // The audio is already on the server when the upload succeeded; do not send it twice.
        audio: up.status === 'done' ? undefined : rec.blob || undefined,
        transcript: transcript.trim(),
        language,
        transcriptSource: transcript.trim() ? source : undefined,
      });

      if (!result.transcript) {
        setBusy(false);
        setMessage({
          tone: 'warn',
          text:
            tx.status === 'error'
              ? 'There are no words yet because transcription did not work (see above). Try again, change the language, or type what was said in the box.'
              : result.notice || 'There are no words yet. Wait for transcription to finish, use live captions, or type what was said in the box.',
        });
        return;
      }

      const recipe = buildRecipe({
        result,
        language,
        contributor,
        audio: rec.blob,
        audioSeconds: rec.seconds || null,
        serverAudio: up.status === 'done' ? up.info : null,
        originalTranscript: originalTranscript || null,
      });
      let notice = result.notice || null;
      let view = null;
      const addNotice = (t) => (notice = notice ? `${notice} ${t}` : t);

      // Preferred recipe language: translate right away when the server can (Amazon Bedrock).
      if (outputLang && outputLang !== language) {
        const target = langByCode(outputLang).name;
        if (server?.features?.translate) {
          try {
            setBusyLabel(`Translating to ${target}…`);
            const res = await translateRecipe({ ...recipe, language }, outputLang);
            recipe.translations = { [outputLang]: res.translation };
            view = outputLang;
          } catch (e) {
            addNotice(`The recipe was created, but translating it to ${target} failed: ${e.message} You can try again from the recipe page.`);
          }
        } else {
          addNotice(`Translation to ${target} needs Amazon Bedrock, which is not available in this mode, so the recipe stays in the spoken language.`);
        }
      }

      if (rec.blob) {
        try {
          await putAudio(recipe.id, rec.blob);
        } catch {
          recipe.hasAudio = !!recipe.serverAudio; // the server copy can still be played
          recipe.audioError = 'The original recording could not be stored in this browser.';
        }
      }
      const saved = saveRecipe(recipe);
      if (!saved) {
        setBusy(false);
        setMessage({ tone: 'error', text: 'Browser storage is full or blocked, so the recipe could not be saved.' });
        return;
      }
      keepServerAudio.current = true; // the saved recipe now owns the server copy
      navigate(`/recipe/${recipe.id}`, { state: { notice, view } });
    } catch (e) {
      setBusy(false);
      setMessage({ tone: 'error', text: e.message || 'Something went wrong while creating the recipe.' });
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 py-8 sm:px-6 sm:py-12">
      <div>
        <p className="eyebrow">New recipe</p>
        <h1 className="mt-1 text-3xl sm:text-4xl">Record it the way it’s told</h1>
        <p className="mt-2 max-w-xl text-ink-soft">
          Speak naturally, “a little of this, until it smells right” included. Nothing is invented: anything missing becomes a
          question for you to answer.
        </p>
      </div>

      <Step n="1" title="Which language is being spoken?">
        <LanguageSelect value={language} onChange={setLanguage} label="Spoken language" disabled={recording} statuses={serverTranscribes ? statuses : null} />
        {serverTranscribes && statuses?.[language] === 'untested' && (
          <p className="mt-3 text-sm text-saffron-700">
            Amazon Transcribe will be asked for {lang.name} ({server.languages[language].transcribeCode}), but this app has not been tested with
            {' '}{lang.name} yet, so accuracy is not guaranteed. Always read the words it produces.
          </p>
        )}
        {!serverTranscribes && language !== 'en' && (
          <p className="mt-3 text-sm text-ink-faint">
            Your original voice is always kept as it is. Without the AWS connection, {lang.name} recordings cannot be transcribed or
            structured automatically; you can type the words and add the details by hand.
          </p>
        )}
        <div className="mt-5">
          <label htmlFor="out-lang" className="mb-1.5 block text-sm font-semibold text-ink-soft">
            Show the finished recipe in
          </label>
          <select
            id="out-lang"
            className="input sm:max-w-xs"
            value={outputLang}
            onChange={(e) => {
              setOutputLang(e.target.value);
              try {
                localStorage.setItem('andaazse.outputLang', e.target.value);
              } catch {
                /* preference is optional */
              }
            }}
          >
            <option value="">Same as spoken ({lang.name})</option>
            {LANGUAGES.filter((l) => l.code !== language).map((l) => (
              <option key={l.code} value={l.code}>
                {l.name} · {l.native}
              </option>
            ))}
          </select>
          {outputLang && outputLang !== language && (
            <p className="mt-1.5 text-xs text-ink-faint">
              {server?.features?.translate
                ? 'Amazon Bedrock will translate it. The original words and your recording are always kept.'
                : 'Translation needs Amazon Bedrock, which is not available right now. The recipe will stay in the spoken language.'}
            </p>
          )}
        </div>
      </Step>

      <Step n="2" title="Record or upload">
        <div className="text-center">
          <MicButton status={rec.status} level={rec.level} onStart={handleStart} onStop={handleStop} />
          <p className="mt-2 font-display text-3xl tabular-nums text-ink" aria-live="off">
            {fmtClock(rec.seconds)}
          </p>
          <p className="mt-1 text-sm text-ink-soft" aria-live="polite">
            {rec.status === 'idle' && !hasAudio && 'Tap the microphone and start talking.'}
            {rec.status === 'requesting' && 'Waiting for microphone permission…'}
            {recording && 'Listening… tap the square when you are done.'}
            {rec.status === 'stopped' && hasAudio && (fileName ? `Loaded ${fileName}` : 'Recording saved. Listen back below.')}
          </p>
        </div>

        {rec.error && <Notice tone="error" className="mt-4">{rec.error}</Notice>}

        {hasAudio && (
          <div className="mt-5 space-y-3">
            <audio controls src={rec.url} preload="metadata" aria-label="Your original recording" />
            <AudioUploadStatus state={up} onRetry={() => runUpload(rec.blob)} />
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={handleReset} className="btn-ghost !min-h-[40px]">
                <RotateCcw className="h-4 w-4" /> Start over
              </button>
            </div>
          </div>
        )}

        <div className="mt-5 flex flex-col gap-3 border-t border-cream-300/70 pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <input ref={fileRef} type="file" accept={ACCEPT_ATTR} className="sr-only" onChange={handleFile} id="audio-upload" />
            <label htmlFor="audio-upload" className="btn-soft cursor-pointer">
              <Upload className="h-4 w-4" /> Upload an audio file
            </label>
            <p className="mt-1.5 text-xs text-ink-faint">MP3, M4A, WAV, WebM, OGG, AAC or FLAC · up to {maxMb} MB</p>
          </div>

          {sr.supported ? (
            <label className="flex cursor-pointer items-start gap-3 sm:max-w-xs">
              <input
                type="checkbox"
                checked={liveCaptions}
                onChange={(e) => setLiveCaptions(e.target.checked)}
                disabled={recording}
                className="mt-1 h-4 w-4 accent-leaf-600"
              />
              <span className="text-sm text-ink-soft">
                <span className="font-semibold text-ink">Live captions while recording</span>
                <br />
                Uses your browser’s speech recognition. Support varies by browser and language.
              </span>
            </label>
          ) : (
            <p className="text-xs text-ink-faint sm:max-w-xs">Live captions are not available in this browser.</p>
          )}
        </div>
        {sr.error && <p className="mt-2 text-xs text-clay-600">{sr.error}</p>}
      </Step>

      <Step n="3" title="Check the words">
        {hasAudio && up.status === 'done' && !serverTranscribes && (
          <Notice tone="warn" className="mb-4">
            <strong>Automatic transcription is not available.</strong>{' '}
            {server?.mode === 'mock'
              ? 'The server is in demo mode (no AWS), so nothing has been transcribed.'
              : 'The server has no Amazon Transcribe configuration.'}{' '}
            Your recording is still kept. Use live captions, or type or paste what was said below.
          </Notice>
        )}
        {hasAudio && server === null && (
          <Notice tone="warn" className="mb-4">
            <strong>The server is not reachable,</strong> so the recording cannot be transcribed. Type or paste what was said below.
          </Notice>
        )}
        {serverTranscribes && hasAudio && (
          <div className="mb-4">
            <TranscriptionStatus
              state={tx}
              canRun={up.status === 'done' && !transcribing}
              onRun={runTranscription}
              offerReplace={tx.offerReplace}
              onReplace={() => {
                setTranscript(originalTranscript);
                setSource('aws-transcribe');
                setTx((t) => ({ ...t, offerReplace: false }));
              }}
            />
          </div>
        )}
        <label htmlFor="transcript" className="mb-1.5 block text-sm font-semibold text-ink-soft">
          What was said {recording && sr.interim && <span className="font-normal text-ink-faint">· hearing: “{sr.interim}”</span>}
        </label>
        <textarea
          id="transcript"
          rows={7}
          className="input resize-y leading-relaxed"
          lang={language}
          value={transcript}
          onChange={(e) => {
            setTranscript(e.target.value);
            setSource('typed');
          }}
          placeholder="Words appear here after transcription or live captions, or type them in. Fix any mistakes before continuing."
        />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <button type="button" onClick={useSample} className="inline-flex items-center gap-1.5 text-sm font-semibold text-leaf-700 hover:text-leaf-800">
            <Wand2 className="h-4 w-4" /> Try with a sample recipe
          </button>
          {transcript && <span className="text-xs text-ink-faint">{transcript.trim().split(/\s+/).length} words</span>}
        </div>

        <div className="mt-5">
          <label htmlFor="who" className="mb-1.5 block text-sm font-semibold text-ink-soft">
            Who is telling this recipe? <span className="font-normal text-ink-faint">(optional)</span>
          </label>
          <input id="who" className="input" value={contributor} onChange={(e) => setContributor(e.target.value)} placeholder="e.g. Ammamma, Paati, Dadi" maxLength={60} />
        </div>
      </Step>

      {message && <Notice tone={message.tone}>{message.text}</Notice>}

      <div>
        <button type="button" onClick={handleCreate} disabled={!canCreate} className="btn-primary w-full !min-h-[52px] text-base shadow-lift">
          {busy ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" /> {busyLabel}
            </>
          ) : uploading ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" /> Saving recording…
            </>
          ) : transcribing ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" /> Transcribing…
            </>
          ) : (
            <>
              <Sparkles className="h-5 w-5" /> Create recipe
            </>
          )}
        </button>
      </div>
    </div>
  );
}
