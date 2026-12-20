export function LogoMark({ className = 'h-9 w-9' }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect width="64" height="64" rx="16" fill="#416b3a" />
      <g fill="#fdfbf6">
        <rect x="14" y="26" width="5" height="12" rx="2.5" />
        <rect x="23" y="18" width="5" height="28" rx="2.5" />
        <rect x="32" y="12" width="5" height="40" rx="2.5" />
        <rect x="41" y="20" width="5" height="24" rx="2.5" />
        <rect x="50" y="27" width="5" height="10" rx="2.5" opacity=".7" />
      </g>
    </svg>
  );
}

export default function Logo({ light = false }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LogoMark />
      <span className={`font-display text-xl font-semibold tracking-tight ${light ? 'text-cream-50' : 'text-ink'}`}>
        Andaaz Se
      </span>
    </span>
  );
}
