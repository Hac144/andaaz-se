import { AlertCircle, CheckCircle2, HelpCircle, Info } from 'lucide-react';

/** Status chip for an ingredient's quantity. Never hides that something is unknown. */
export function QtyBadge({ status }) {
  if (status === 'missing')
    return (
      <span className="chip bg-saffron-100 text-saffron-700">
        <HelpCircle className="h-3.5 w-3.5" /> Amount not given
      </span>
    );
  if (status === 'vague')
    return (
      <span className="chip bg-saffron-100 text-saffron-700">
        <AlertCircle className="h-3.5 w-3.5" /> Unclear amount
      </span>
    );
  if (status === 'confirmed')
    return (
      <span className="chip bg-leaf-100 text-leaf-800">
        <CheckCircle2 className="h-3.5 w-3.5" /> Confirmed
      </span>
    );
  return null; // 'stated' — said in the recording, nothing to flag
}

export function Notice({ tone = 'info', children, className = '' }) {
  const tones = {
    info: 'border-leaf-200 bg-leaf-50 text-leaf-900',
    warn: 'border-saffron-200 bg-saffron-100/70 text-saffron-700',
    error: 'border-clay-100 bg-clay-100/70 text-clay-600',
  };
  return (
    <div className={`flex gap-3 rounded-2xl border p-3.5 text-sm leading-relaxed ${tones[tone]} ${className}`} role={tone === 'error' ? 'alert' : undefined}>
      <Info className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
