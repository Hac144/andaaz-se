import { CheckCircle2, CloudOff, Loader2, RefreshCw } from 'lucide-react';
import { fmtBytes } from '../lib/audioRules.js';

/**
 * Shows what happened to the original audio on the server.
 * state: { status: 'uploading' | 'done' | 'error' | 'offline', progress, info, error }
 * Transcription has its own status (TranscriptionStatus); this component only reports storage.
 */
export default function AudioUploadStatus({ state, onRetry }) {
  if (!state || state.status === 'idle') return null;

  if (state.status === 'uploading') {
    const pct = Math.round((state.progress || 0) * 100);
    return (
      <div className="rounded-2xl border border-leaf-200 bg-leaf-50 p-3.5 text-sm" role="status" aria-live="polite">
        <div className="flex items-center gap-2 font-semibold text-leaf-900">
          <Loader2 className="h-4 w-4 animate-spin" /> Saving your original recording to the server… {pct > 0 && pct < 100 ? `${pct}%` : ''}
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-leaf-100" aria-hidden="true">
          <div className="h-full rounded-full bg-leaf-600 transition-all" style={{ width: `${Math.max(4, pct)}%` }} />
        </div>
      </div>
    );
  }

  if (state.status === 'offline') {
    return (
      <div className="flex gap-3 rounded-2xl border border-saffron-200 bg-saffron-100/70 p-3.5 text-sm text-saffron-700" role="status">
        <CloudOff className="mt-0.5 h-4 w-4 shrink-0" />
        <p>
          The server is not reachable, so this recording is kept <strong>only in this browser</strong> for now. You can still
          create the recipe.
        </p>
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="rounded-2xl border border-clay-100 bg-clay-100/70 p-3.5 text-sm text-clay-600" role="alert">
        <p className="font-semibold">The recording could not be saved to the server.</p>
        <p className="mt-0.5">{state.error}</p>
        <p className="mt-1 text-xs">Your recording is still here in the browser and has not been lost.</p>
        {onRetry && state.retryable !== false && (
          <button type="button" onClick={onRetry} className="mt-2 inline-flex items-center gap-1.5 font-semibold underline">
            <RefreshCw className="h-3.5 w-3.5" /> Try again
          </button>
        )}
      </div>
    );
  }

  const info = state.info;
  return (
    <div className="rounded-2xl border border-leaf-200 bg-leaf-50 p-3.5 text-sm text-leaf-900" role="status">
      <div className="flex items-center gap-2 font-semibold">
        <CheckCircle2 className="h-4 w-4 text-leaf-600" /> Original recording saved on the server
      </div>
      <dl className="mt-2 grid grid-cols-[auto,1fr] gap-x-4 gap-y-0.5 text-xs text-leaf-800">
        <dt className="text-leaf-700">File</dt>
        <dd className="truncate">{info.originalName}</dd>
        <dt className="text-leaf-700">Type · size</dt>
        <dd>
          {info.mime} · {fmtBytes(info.size)}
        </dd>
        <dt className="text-leaf-700">Reference</dt>
        <dd className="truncate font-mono">{info.id}</dd>
        <dt className="text-leaf-700">Stored in</dt>
        <dd>{info.storage === 'local' ? 'Temporary development storage' : info.storage === 's3' ? 'Amazon S3 (private bucket)' : info.storage}</dd>
      </dl>
    </div>
  );
}
