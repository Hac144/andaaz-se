import { Loader2, Mic, Square } from 'lucide-react';

/**
 * The big microphone control. While recording, soft rings pulse outward and the
 * inner disc grows with the real input level from the recorder.
 */
export default function MicButton({ status, level = 0, onStart, onStop }) {
  const recording = status === 'recording';
  const busy = status === 'requesting';
  const scale = 1 + level * 0.28;

  return (
    <div className="relative mx-auto flex h-52 w-52 items-center justify-center sm:h-60 sm:w-60">
      {recording && (
        <>
          <span className="absolute inset-6 animate-ring-out rounded-full bg-clay-500/30" />
          <span className="absolute inset-6 animate-ring-out-slow rounded-full bg-clay-500/20" />
        </>
      )}
      <span
        className={`absolute inset-3 rounded-full border transition-colors ${
          recording ? 'border-clay-500/40 bg-clay-100/60' : 'border-leaf-200 bg-leaf-50'
        }`}
      />
      {/* The halo reacts to the real input level; the button itself stays still so it is easy to tap. */}
      {recording && (
        <span
          aria-hidden="true"
          style={{ transform: `scale(${scale})` }}
          className="absolute h-28 w-28 rounded-full bg-clay-500/25 transition-transform duration-100 sm:h-32 sm:w-32"
        />
      )}
      <button
        type="button"
        onClick={recording ? onStop : onStart}
        disabled={busy}
        aria-label={recording ? 'Stop recording' : 'Start recording'}
        className={`relative flex h-28 w-28 items-center justify-center rounded-full text-cream-50 shadow-lift transition-colors sm:h-32 sm:w-32 ${
          recording ? 'bg-clay-500 hover:bg-clay-600' : 'bg-leaf-600 hover:bg-leaf-700'
        } disabled:opacity-70`}
      >
        {busy ? (
          <Loader2 className="h-10 w-10 animate-spin" />
        ) : recording ? (
          <Square className="h-9 w-9 fill-current" />
        ) : (
          <Mic className="h-11 w-11" />
        )}
      </button>
    </div>
  );
}
