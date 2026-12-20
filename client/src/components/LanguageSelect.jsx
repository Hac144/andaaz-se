import { LANGUAGES } from '../lib/languages.js';

/** Chip-style language picker. Works well on a phone (big touch targets, scrolls sideways). */
const STATUS_TEXT = { verified: 'tested ✓', untested: 'not tested yet' };

/**
 * @param statuses optional map { code: 'verified' | 'untested' } from the server. Shown only when given,
 *                 so the UI never implies a language is tested unless the server says so.
 */
export default function LanguageSelect({ value, onChange, label = 'Language', disabled = false, exclude = [], statuses = null }) {
  const langs = LANGUAGES.filter((l) => !exclude.includes(l.code));
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="mb-2 text-sm font-semibold text-ink-soft">{label}</legend>
      <div role="radiogroup" aria-label={label} className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {langs.map((l) => {
          const active = l.code === value;
          return (
            <button
              key={l.code}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(l.code)}
              className={`flex min-h-[48px] shrink-0 flex-col items-start justify-center rounded-2xl border px-4 py-1.5 text-left transition ${
                active
                  ? 'border-leaf-500 bg-leaf-100 text-leaf-900 shadow-sm'
                  : 'border-cream-300 bg-white/80 text-ink-soft hover:border-leaf-300'
              } disabled:opacity-50`}
            >
              <span className="text-[15px] font-semibold leading-tight">{l.native}</span>
              <span className="text-[11px] leading-tight text-ink-faint">
                {l.name}
                {statuses?.[l.code] && (
                  <span className={statuses[l.code] === 'verified' ? ' text-leaf-700' : ' text-saffron-700'}> · {STATUS_TEXT[statuses[l.code]]}</span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
