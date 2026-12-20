import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  BookmarkCheck,
  BookmarkPlus,
  ChefHat,
  Cloud,
  Check,
  ChevronDown,
  Clock,
  Download,
  Languages,
  Loader2,
  Pencil,
  Plus,
  Share2,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { Notice, QtyBadge } from '../components/Badges.jsx';
import { audioFileUrl, translateRecipe } from '../lib/api.js';
import { LANGUAGES, langByCode } from '../lib/languages.js';
import { detectTime, openQuestions } from '../lib/recipeParser.js';
import { SOURCE_LABELS } from '../lib/recipeFactory.js';
import { deleteRecipe, getAudio, getRecipe, getSyncState, onSyncChange, recipeToText, saveRecipe } from '../lib/storage.js';
import { fmtClock } from '../hooks/useRecorder.js';

const PROCESSOR_LABELS = {
  'local-heuristic': 'Basic draft made on this device with simple rules (not AI)',
  bedrock: 'Structured by Amazon Bedrock (AI)',
  server: 'Server',
};

const STORE_LABELS = { dynamodb: 'Amazon DynamoDB', local: 'the server’s development storage' };

function useSync() {
  const [s, setS] = useState(getSyncState());
  useEffect(() => onSyncChange(setS), []);
  return s;
}

// ------------------------------------------------------------ helpers ------

function useRecipe(id) {
  const [recipe, setRecipe] = useState(() => getRecipe(id));
  useEffect(() => {
    setRecipe(getRecipe(id));
  }, [id]);

  const update = useCallback(
    (fn) => {
      setRecipe((prev) => {
        if (!prev) return prev;
        const next = fn(structuredClone(prev));
        return saveRecipe(next) || next;
      });
    },
    [],
  );
  return [recipe, update];
}

function useAudioUrl(id, enabled, serverId) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let made = null;
    let alive = true;
    if (!enabled) return undefined;
    getAudio(id).then((blob) => {
      if (!alive) return;
      if (blob) {
        made = URL.createObjectURL(blob);
        setUrl(made);
      } else if (serverId) {
        setUrl(audioFileUrl(serverId)); // browser copy missing: play the server's original
      }
    });
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [id, enabled, serverId]);
  return url;
}

// ---------------------------------------------------- clarification card ----

function ClarificationItem({ c, onAnswer, onSkip }) {
  const [value, setValue] = useState('');
  const labels = {
    quantity: 'Quantity',
    timing: 'Timing',
    title: 'Dish name',
    system: 'Note',
    other: 'Question',
  };
  const submit = (e) => {
    e.preventDefault();
    if (value.trim()) onAnswer(c, value.trim());
  };
  return (
    <li className="rounded-2xl border border-saffron-200 bg-white p-4">
      <div className="mb-1.5 flex items-center gap-2">
        <span className="chip bg-saffron-100 text-saffron-700">{labels[c.type] || 'Question'}</span>
      </div>
      <p className="text-[15px] leading-relaxed text-ink">{c.question}</p>
      {c.suggestion && (
        <p className="mt-2 flex items-start gap-1.5 rounded-xl bg-cream-100 px-3 py-2 text-xs text-ink-soft">
          <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-saffron-700" />
          <span>
            <strong>AI suggestion, not from the recording:</strong> {c.suggestion}. Only use it if it matches how this dish is really made.
          </span>
        </p>
      )}
      {c.type !== 'system' ? (
        <form onSubmit={submit} className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            className="input"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={
              c.type === 'quantity' ? 'e.g. 1 teaspoon' : c.type === 'timing' ? 'e.g. 5 minutes, or until golden' : 'Type your answer'
            }
            aria-label="Your answer"
          />
          <div className="flex gap-2">
            <button type="submit" disabled={!value.trim()} className="btn-primary !min-h-[44px]">
              <Check className="h-4 w-4" /> Save
            </button>
            <button type="button" onClick={() => onSkip(c)} className="btn-ghost !min-h-[44px]">
              {c.type === 'quantity' && c.question.includes('says “') ? 'Keep as spoken' : 'Not sure'}
            </button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => onSkip(c)} className="btn-ghost mt-3 !min-h-[40px]">
          Got it
        </button>
      )}
    </li>
  );
}

// ----------------------------------------------------------- editors -------

function IngredientEditor({ ingredients, onChange }) {
  const set = (i, patch) => onChange(ingredients.map((ing, n) => (n === i ? { ...ing, ...patch } : ing)));
  return (
    <div className="space-y-2">
      {ingredients.map((ing, i) => (
        <div key={ing.id} className="flex gap-2">
          <input
            className="input !w-32 shrink-0 sm:!w-40"
            value={ing.qtyText || ''}
            placeholder="Amount"
            aria-label={`Amount for ${ing.name}`}
            onChange={(e) => {
              const v = e.target.value;
              set(i, { qtyText: v || null, status: v ? 'confirmed' : 'missing' });
            }}
          />
          <input className="input" value={ing.name} aria-label="Ingredient" onChange={(e) => set(i, { name: e.target.value })} />
          <button
            type="button"
            aria-label={`Remove ${ing.name}`}
            className="btn-ghost !min-h-[44px] !px-3"
            onClick={() => onChange(ingredients.filter((_, n) => n !== i))}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="btn-soft !min-h-[40px]"
        onClick={() =>
          onChange([...ingredients, { id: `i${Date.now().toString(36)}`, name: '', qtyText: null, status: 'missing', spoken: null }])
        }
      >
        <Plus className="h-4 w-4" /> Add ingredient
      </button>
    </div>
  );
}

function StepEditor({ steps, onChange }) {
  const set = (i, patch) => onChange(steps.map((s, n) => (n === i ? { ...s, ...patch } : s)));
  return (
    <div className="space-y-2">
      {steps.map((s, i) => (
        <div key={s.id} className="flex gap-2">
          <span className="mt-2.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-leaf-100 text-xs font-bold text-leaf-800">
            {i + 1}
          </span>
          <textarea
            className="input min-h-[44px] resize-y"
            rows={2}
            value={s.text}
            aria-label={`Step ${i + 1}`}
            onChange={(e) => {
              const t = detectTime(e.target.value);
              set(i, { text: e.target.value, timerSeconds: t ? t.seconds : s.timerSeconds ?? null, timeText: t ? t.text : s.timeText ?? null });
            }}
          />
          <button type="button" aria-label={`Remove step ${i + 1}`} className="btn-ghost !min-h-[44px] !px-3" onClick={() => onChange(steps.filter((_, n) => n !== i))}>
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="btn-soft !min-h-[40px]"
        onClick={() => onChange([...steps, { id: `s${Date.now().toString(36)}`, text: '', timerSeconds: null, timeText: null }])}
      >
        <Plus className="h-4 w-4" /> Add step
      </button>
    </div>
  );
}

// ------------------------------------------------------------- page --------

export default function RecipePage() {
  const { id } = useParams();
  const nav = useNavigate();
  const location = useLocation();
  const [recipe, update] = useRecipe(id);
  const audioUrl = useAudioUrl(id, !!recipe?.hasAudio, recipe?.serverAudio?.id);

  const [editing, setEditing] = useState(false);
  const [view, setView] = useState(() => (location.state?.view && getRecipe(id)?.translations?.[location.state.view] ? location.state.view : 'original')); // 'original' | language code of a translation
  const sync = useSync();
  const [targetLang, setTargetLang] = useState('');
  const [translating, setTranslating] = useState(false);
  const [translateMsg, setTranslateMsg] = useState(null);
  const [toast, setToast] = useState('');
  const [showTranscript, setShowTranscript] = useState(false);

  const open = useMemo(() => (recipe ? recipe.clarifications.filter((c) => !c.resolved) : []), [recipe]);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(''), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  if (!recipe) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <h1 className="text-3xl">Recipe not found</h1>
        <p className="mt-2 text-ink-soft">It may have been deleted, or it was saved in a different browser.</p>
        <Link to="/cookbook" className="btn-primary mt-6">
          Back to cookbook
        </Link>
      </div>
    );
  }

  const spoken = langByCode(recipe.language);
  const tr = view !== 'original' ? recipe.translations?.[view] : null;
  const shownTitle = tr?.title || recipe.title || 'Untitled recipe';
  const trIng = (ing) => tr?.ingredients?.find((x) => x.id === ing.id);
  const trStep = (s) => tr?.steps?.find((x) => x.id === s.id);

  const answer = (c, text) =>
    update((r) => {
      r.clarifications = r.clarifications.map((x) => (x.id === c.id ? { ...x, answer: text, resolved: true } : x));
      if (c.type === 'quantity') {
        r.ingredients = r.ingredients.map((i) => (i.id === c.ref ? { ...i, qtyText: text, status: 'confirmed' } : i));
      } else if (c.type === 'timing') {
        r.steps = r.steps.map((s) => {
          if (s.id !== c.ref) return s;
          const t = detectTime(text);
          return { ...s, note: text, timerSeconds: t ? t.seconds : s.timerSeconds, timeText: t ? t.text : s.timeText };
        });
      } else if (c.type === 'title') {
        r.title = text;
      }
      return r;
    });

  const skip = (c) =>
    update((r) => {
      r.clarifications = r.clarifications.map((x) => (x.id === c.id ? { ...x, resolved: true, skipped: true } : x));
      // "Keep as spoken": the vague wording is the cook's real instruction.
      if (c.type === 'quantity') {
        r.ingredients = r.ingredients.map((i) => (i.id === c.ref && i.status === 'vague' ? { ...i, status: 'stated' } : i));
      }
      return r;
    });

  const doTranslate = async () => {
    if (!targetLang) return;
    setTranslating(true);
    setTranslateMsg(null);
    try {
      const res = await translateRecipe(recipe, targetLang);
      update((r) => {
        r.translations = { ...(r.translations || {}), [targetLang]: res.translation };
        return r;
      });
      setView(targetLang);
    } catch (e) {
      setTranslateMsg(
        e.status === 501 || e.status === 404 || e.name === 'TypeError' || e.name === 'AbortError'
          ? e.body?.error ||
              'Translation needs Amazon Bedrock on the server, which is not available. Nothing has been translated and no text was made up.'
          : e.message,
      );
    } finally {
      setTranslating(false);
    }
  };

  const share = async () => {
    const text = recipeToText(recipe);
    try {
      if (navigator.share) {
        await navigator.share({ title: recipe.title || 'Family recipe', text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setToast('Recipe copied to clipboard');
    } catch (e) {
      if (e?.name !== 'AbortError') setToast('Could not share from this browser. Try Download.');
    }
  };

  const download = () => {
    const blob = new Blob([recipeToText(recipe)], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(recipe.title || 'recipe').replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'recipe'}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const remove = async () => {
    if (!window.confirm('Delete this recipe and its recording from this browser?')) return;
    await deleteRecipe(recipe.id);
    nav('/cookbook');
  };

  const prep = recipe.prepTime;
  const saved = recipe.status === 'saved';
  const noticeFromProcess = location.state?.notice;

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      {/* header */}
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <p className="eyebrow">{saved ? 'In your cookbook' : 'Draft recipe'}</p>
          {editing ? (
            <input
              className="input mt-1 !font-display !text-2xl"
              value={recipe.title}
              onChange={(e) => update((r) => ({ ...r, title: e.target.value }))}
              placeholder="Dish name"
              aria-label="Dish name"
            />
          ) : (
            <h1 className="mt-1 break-words text-3xl sm:text-5xl" lang={view === 'original' ? recipe.language : view}>
              {shownTitle}
            </h1>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            {recipe.contributor && <span className="chip bg-cream-200 text-ink-soft">Told by {recipe.contributor}</span>}
            <span className="chip bg-cream-200 text-ink-soft">Spoken in {spoken.name}</span>
            <span className="chip bg-cream-200 text-ink-soft" title={prep.basis || ''}>
              <Clock className="h-3.5 w-3.5" />
              {prep.minutes ? (
                <>
                  {prep.estimated ? '≈ ' : ''}
                  {prep.minutes} min{prep.estimated ? ' (estimate)' : ''}
                </>
              ) : (
                'Time not stated'
              )}
            </span>
            {recipe.servings && (
              <span className="chip bg-cream-200 text-ink-soft">
                <Users className="h-3.5 w-3.5" /> Serves {recipe.servings.value}
              </span>
            )}
          </div>
          {prep.estimated && prep.basis && <p className="mt-2 text-xs text-ink-faint">Time estimate: {prep.basis}.</p>}
        </div>

        <div className="flex flex-wrap gap-2 sm:justify-end">
          <Link to={`/cook/${recipe.id}${view !== 'original' && tr ? `?lang=${view}` : ''}`} className="btn-primary">
            <ChefHat className="h-4 w-4" /> Cook
          </Link>
          {!saved ? (
            <button type="button" className="btn-soft" onClick={() => { update((r) => ({ ...r, status: 'saved' })); setToast('Saved to your cookbook'); }}>
              <BookmarkPlus className="h-4 w-4" /> Save to cookbook
            </button>
          ) : (
            <span className="chip self-center bg-leaf-100 px-3 py-2 text-leaf-800" title="Saved in this browser. Also copied to the server cookbook when it is reachable.">
              <BookmarkCheck className="h-4 w-4" /> Saved
            </span>
          )}
        </div>
      </div>

      {noticeFromProcess && <Notice tone="info" className="mb-4">{noticeFromProcess}</Notice>}

      {recipe.needsAi && (
        <Notice tone="warn" className="mb-4">
          Automatic structuring was not available for this recording (it needs Amazon Bedrock, and the basic on-device parser only
          reads English). Your words are kept exactly as spoken in the steps. Tap <strong>Edit</strong> to add ingredients and
          amounts yourself.
        </Notice>
      )}

      {recipe.processor === 'bedrock' && (
        <p className="mb-4 flex items-start gap-2 rounded-2xl bg-cream-100 px-4 py-3 text-xs leading-relaxed text-ink-soft">
          <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-leaf-700" />
          <span>
            <strong>How to read this page.</strong> Ingredients, amounts and steps come only from what was said; Amazon Bedrock
            organised and tidied the wording, and every amount was checked against the transcript. Anything missing is a question
            below, not a guess. Notes that are <em>not</em> from the recording are always marked “AI suggestion”.
          </span>
        </p>
      )}
      {sync.state === 'synced' && saved && (
        <p className="mb-4 flex items-center gap-1.5 text-xs text-ink-faint">
          <Cloud className="h-3.5 w-3.5" /> Also stored in {STORE_LABELS[sync.store] || 'the server cookbook'}.
        </p>
      )}
      {sync.state === 'offline' && saved && (
        <p className="mb-4 text-xs text-saffron-700">The server cookbook could not be reached. This recipe is saved in this browser and will sync when the server is back.</p>
      )}

      {/* original voice */}
      {recipe.hasAudio && (
        <section className="card mb-6 p-4 sm:p-5">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-sans text-sm font-bold uppercase tracking-wider text-leaf-700">Original voice</h2>
            {recipe.audioSeconds ? <span className="text-xs text-ink-faint">{fmtClock(recipe.audioSeconds)}</span> : null}
          </div>
          {audioUrl ? <audio controls src={audioUrl} preload="metadata" aria-label="Original recording" /> : <p className="text-sm text-ink-faint">Loading recording…</p>}
          <p className="mt-2 text-xs text-ink-faint">
            {recipe.serverAudio
              ? recipe.serverAudio.storage === 's3'
                ? 'The original is stored unchanged in this browser and in a private Amazon S3 bucket.'
                : 'The original is stored unchanged in this browser and in the server’s temporary development storage.'
              : 'The original is stored unchanged in this browser only.'}
            {recipe.transcriptSource === 'none' || !recipe.transcript
              ? ' This recording has not been transcribed.'
              : ` Words from: ${SOURCE_LABELS[recipe.transcriptSource] || recipe.transcriptSource}.`}
          </p>
        </section>
      )}
      {recipe.audioError && <Notice tone="warn" className="mb-6">{recipe.audioError}</Notice>}

      {/* clarifications */}
      {open.length > 0 && (
        <section className="mb-6 rounded-3xl border border-saffron-200 bg-saffron-100/50 p-4 sm:p-6" aria-labelledby="clar-h">
          <h2 id="clar-h" className="font-display text-xl">
            {open.length} thing{open.length > 1 ? 's' : ''} to confirm
          </h2>
          <p className="mt-1 text-sm text-ink-soft">
            These were missing or unclear in the recording. Nothing has been guessed. Answer what you know and skip the rest.
          </p>
          <ul className="mt-4 space-y-3">
            {open.map((c) => (
              <ClarificationItem key={c.id} c={c} onAnswer={answer} onSkip={skip} />
            ))}
          </ul>
        </section>
      )}
      {open.length === 0 && recipe.clarifications.length > 0 && (
        <p className="mb-6 flex items-center gap-2 text-sm font-semibold text-leaf-700">
          <Check className="h-4 w-4" /> All questions answered
        </p>
      )}

      {/* translation view switcher */}
      {Object.keys(recipe.translations || {}).length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2" role="tablist" aria-label="Recipe language">
          <button role="tab" aria-selected={view === 'original'} onClick={() => setView('original')} className={`chip px-3 py-1.5 ${view === 'original' ? 'bg-leaf-600 text-cream-50' : 'bg-cream-200 text-ink-soft'}`}>
            Original · {spoken.name}
          </button>
          {Object.keys(recipe.translations).map((code) => (
            <button key={code} role="tab" aria-selected={view === code} onClick={() => setView(code)} className={`chip px-3 py-1.5 ${view === code ? 'bg-leaf-600 text-cream-50' : 'bg-cream-200 text-ink-soft'}`}>
              {langByCode(code).native}
            </button>
          ))}
        </div>
      )}

      {/* body */}
      <div className="grid gap-6 md:grid-cols-5">
        <section className="card p-5 sm:p-6 md:col-span-2" aria-labelledby="ing-h">
          <div className="mb-4 flex items-center justify-between">
            <h2 id="ing-h" className="text-2xl">Ingredients</h2>
            <button type="button" onClick={() => setEditing((v) => !v)} disabled={view !== 'original'} className="btn-ghost !min-h-[38px] !px-3.5 !py-1.5 text-xs">
              {editing ? <Check className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
              {editing ? 'Done' : 'Edit'}
            </button>
          </div>

          {editing ? (
            <IngredientEditor ingredients={recipe.ingredients} onChange={(ingredients) => update((r) => ({ ...r, ingredients }))} />
          ) : recipe.ingredients.length ? (
            <ul className="divide-y divide-cream-200">
              {recipe.ingredients.map((ing) => {
                const t = trIng(ing);
                return (
                  <li key={ing.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2.5">
                    <span className="text-[15px] capitalize" lang={view === 'original' ? undefined : view}>
                      {t?.name || ing.name}
                      {view === 'original' && ing.spoken && ing.qtyText && ing.spoken.toLowerCase() !== ing.qtyText.toLowerCase() && (
                        <span className="mt-0.5 block text-[11px] font-normal normal-case text-ink-faint" lang={recipe.language}>
                          said: “{ing.spoken}”
                        </span>
                      )}
                    </span>
                    <span className="flex items-center gap-2">
                      {(t?.qtyText ?? ing.qtyText) ? (
                        <span className="font-semibold tabular-nums">{t?.qtyText ?? ing.qtyText}</span>
                      ) : null}
                      {ing.accompaniment && ing.status === 'missing' ? (
                        <span className="chip bg-cream-200 text-ink-soft">To serve</span>
                      ) : (
                        <QtyBadge status={ing.status} />
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-ink-faint">No ingredients were detected. Use Edit to add them.</p>
          )}
        </section>

        <section className="card p-5 sm:p-6 md:col-span-3" aria-labelledby="steps-h">
          <h2 id="steps-h" className="mb-4 text-2xl">Method</h2>
          {editing ? (
            <StepEditor steps={recipe.steps} onChange={(steps) => update((r) => ({ ...r, steps }))} />
          ) : recipe.steps.length ? (
            <ol className="space-y-4">
              {recipe.steps.map((s, i) => (
                <li key={s.id} className="flex gap-3.5">
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-leaf-600 text-sm font-bold text-cream-50">{i + 1}</span>
                  <div className="min-w-0">
                    <p className="text-[16px] leading-relaxed" lang={view === 'original' ? undefined : view}>{trStep(s)?.text || s.text}</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {s.timeText && (
                        <span className="chip bg-leaf-100 text-leaf-800">
                          <Clock className="h-3 w-3" /> {s.timeText}
                        </span>
                      )}
                      {s.note && <span className="chip bg-cream-200 text-ink-soft">Note: {s.note}</span>}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-ink-faint">No steps were detected. Use Edit to add them.</p>
          )}
        </section>
      </div>

      {recipe.aiSuggestions?.length > 0 && (
        <section className="mt-6 rounded-3xl border border-dashed border-saffron-200 bg-white/60 p-5 sm:p-6" aria-labelledby="ai-h">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-saffron-700" />
            <h2 id="ai-h" className="text-xl">AI suggestions</h2>
            <span className="chip bg-saffron-100 text-saffron-700">Not from the recording</span>
          </div>
          <p className="mt-1 text-sm text-ink-soft">
            These were added by the AI model. They are kept apart from the family recipe and are not used in cooking mode.
          </p>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[15px] text-ink-soft">
            {recipe.aiSuggestions.map((a) => (
              <li key={a.id}>{a.text}</li>
            ))}
          </ul>
        </section>
      )}

      {/* translate */}
      <section className="card mt-6 p-5 sm:p-6" aria-labelledby="tr-h">
        <div className="flex items-center gap-2">
          <Languages className="h-5 w-5 text-leaf-600" />
          <h2 id="tr-h" className="text-xl">Translate this recipe</h2>
        </div>
        <p className="mt-1 text-sm text-ink-soft">
          Translation is done by Amazon Bedrock on the server and is never faked in the browser. Every number is checked against the
          original, and a translation that changes one is refused. Your original words always stay as they were.
        </p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <select className="input sm:max-w-xs" value={targetLang} onChange={(e) => setTargetLang(e.target.value)} aria-label="Translate into">
            <option value="">Choose a language…</option>
            {LANGUAGES.filter((l) => l.code !== recipe.language).map((l) => (
              <option key={l.code} value={l.code}>
                {l.name} · {l.native}
              </option>
            ))}
          </select>
          <button type="button" className="btn-soft" onClick={doTranslate} disabled={!targetLang || translating}>
            {translating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Languages className="h-4 w-4" />} Translate
          </button>
        </div>
        {translateMsg && <Notice tone="warn" className="mt-3">{translateMsg}</Notice>}
        {view !== 'original' && tr && (
          <Notice tone="info" className="mt-3">
            Machine translation into {langByCode(view).name} by Amazon Bedrock. It can contain mistakes, especially for regional
            ingredient names. Please check it with someone who speaks {langByCode(view).name}. Switch to “Original” to see the
            family’s own words.
          </Notice>
        )}
      </section>

      {/* transcript */}
      <section className="mt-6">
        <button type="button" onClick={() => setShowTranscript((v) => !v)} className="flex w-full items-center justify-between rounded-2xl border border-cream-300 bg-white/70 px-4 py-3 text-left text-sm font-semibold text-ink-soft" aria-expanded={showTranscript}>
          <span>
            What was said <span className="font-normal text-ink-faint">· {SOURCE_LABELS[recipe.transcriptSource] || recipe.transcriptSource} · {PROCESSOR_LABELS[recipe.processor] || recipe.processor}</span>
          </span>
          <ChevronDown className={`h-4 w-4 transition ${showTranscript ? 'rotate-180' : ''}`} />
        </button>
        {showTranscript && (
          <div className="mt-2 space-y-3">
            <div className="rounded-2xl bg-white/70 p-4">
              <p className="mb-1 text-xs font-bold uppercase tracking-wider text-ink-faint">
                {recipe.originalTranscript && recipe.originalTranscript !== recipe.transcript ? 'Transcript used (edited by you)' : 'Transcript'}
              </p>
              <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-ink-soft" lang={recipe.language}>
                {recipe.transcript || 'No transcript.'}
              </p>
            </div>
            {recipe.originalTranscript && recipe.originalTranscript !== recipe.transcript && (
              <div className="rounded-2xl bg-white/70 p-4">
                <p className="mb-1 text-xs font-bold uppercase tracking-wider text-ink-faint">Original machine transcript (Amazon Transcribe, unedited)</p>
                <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-ink-soft" lang={recipe.language}>
                  {recipe.originalTranscript}
                </p>
              </div>
            )}
          </div>
        )}
      </section>

      {/* actions */}
      <div className="mt-8 flex flex-wrap gap-2">
        <button type="button" onClick={share} className="btn-ghost">
          <Share2 className="h-4 w-4" /> Share
        </button>
        <button type="button" onClick={download} className="btn-ghost">
          <Download className="h-4 w-4" /> Download text
        </button>
        <button type="button" onClick={remove} className="btn-danger ml-auto">
          <Trash2 className="h-4 w-4" /> Delete
        </button>
      </div>

      {toast && (
        <div role="status" className="fixed bottom-24 left-1/2 z-40 -translate-x-1/2 rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-cream-50 shadow-lift md:bottom-8">
          {toast}
        </div>
      )}
    </div>
  );
}
