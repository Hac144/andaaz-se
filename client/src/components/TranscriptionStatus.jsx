import { CheckCircle2, FileAudio, Loader2, RefreshCw, TriangleAlert } from 'lucide-react';

/**
 * What happened when we tried to turn the audio into words.
 * state: { status: 'idle' | 'running' | 'done' | 'error' | 'unavailable', message?, seconds?, languageCode?, cached? }
 */
export default function TranscriptionStatus({ state, onRun, canRun, offerReplace, onReplace }) {
  if (!state || state.status === 'idle') {
    return canRun ? (
      <button type="button" onClick={onRun} className="btn-soft !min-h-[40px]">
        <FileAudio className="h-4 w-4" /> Transcribe with Amazon Transcribe
      </button>
    ) : null;
  }

  if (state.status === 'running') {
    return (
      <div className="flex items-start gap-3 rounded-2xl border border-leaf-200 bg-leaf-50 p-3.5 text-sm text-leaf-900" role="status" aria-live="polite">
        <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />
        <p>
          <strong>Amazon Transcribe is listening to your recording…</strong>
          <br />
          This usually takes under a minute. {state.seconds > 0 ? `${state.seconds}s so far.` : ''}
        </p>
      </div>
    );
  }

  if (state.status === 'done') {
    return (
      <div className="rounded-2xl border border-leaf-200 bg-leaf-50 p-3.5 text-sm text-leaf-900" role="status">
        <p className="flex items-center gap-2 font-semibold">
          <CheckCircle2 className="h-4 w-4 text-leaf-600" /> Transcribed by Amazon Transcribe
          {state.languageCode ? <span className="font-normal text-leaf-700">({state.languageCode})</span> : null}
          {state.cached ? <span className="font-normal text-leaf-700">· reused, not run again</span> : null}
        </p>
        <p className="mt-1 text-xs text-leaf-800">
          Machine transcripts can have mistakes, especially with regional words. Read it below and fix anything wrong before
          creating the recipe. Your original machine transcript is kept as it was.
        </p>
        {offerReplace && (
          <button type="button" onClick={onReplace} className="mt-2 text-xs font-semibold underline">
            Use Amazon Transcribe’s version instead of what you typed
          </button>
        )}
        {canRun && (
          <button type="button" onClick={onRun} className="mt-2 ml-0 inline-flex items-center gap-1.5 text-xs font-semibold underline">
            <RefreshCw className="h-3 w-3" /> Transcribe again
          </button>
        )}
      </div>
    );
  }

  if (state.status === 'unavailable') {
    return (
      <div className="flex gap-3 rounded-2xl border border-saffron-200 bg-saffron-100/70 p-3.5 text-sm text-saffron-700" role="status">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
        <p>{state.message}</p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-clay-100 bg-clay-100/70 p-3.5 text-sm text-clay-600" role="alert">
      <p className="font-semibold">The recording could not be transcribed.</p>
      <p className="mt-0.5">{state.message}</p>
      <p className="mt-1 text-xs">Your recording is safe. You can try again, change the spoken language above, or type what was said.</p>
      {canRun && (
        <button type="button" onClick={onRun} className="mt-2 inline-flex items-center gap-1.5 font-semibold underline">
          <RefreshCw className="h-3.5 w-3.5" /> Try again
        </button>
      )}
    </div>
  );
}
