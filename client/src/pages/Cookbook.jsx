import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, ChefHat, Clock, HelpCircle, Mic, Search, Volume2 } from 'lucide-react';
import { getSyncState, listRecipes, onSyncChange, syncWithServer } from '../lib/storage.js';
import { langByCode } from '../lib/languages.js';
import { openQuestions } from '../lib/recipeParser.js';

function RecipeCard({ r }) {
  const open = openQuestions(r);
  return (
    <li>
      <Link
        to={`/recipe/${r.id}`}
        className="card group flex h-full flex-col p-5 transition hover:-translate-y-0.5 hover:shadow-lift"
      >
        <div className="flex items-start justify-between gap-3">
          <h3 className="break-words text-xl leading-snug group-hover:text-leaf-700">{r.title || 'Untitled recipe'}</h3>
          {r.status !== 'saved' && <span className="chip shrink-0 bg-cream-200 text-ink-soft">Draft</span>}
        </div>
        {r.contributor && <p className="mt-1 text-sm text-ink-soft">Told by {r.contributor}</p>}
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-4 text-xs">
          <span className="chip bg-leaf-100 text-leaf-800">{langByCode(r.language).native}</span>
          {r.hasAudio && (
            <span className="chip bg-cream-200 text-ink-soft">
              <Volume2 className="h-3 w-3" /> Voice kept
            </span>
          )}
          {r.prepTime?.minutes ? (
            <span className="chip bg-cream-200 text-ink-soft">
              <Clock className="h-3 w-3" /> {r.prepTime.estimated ? '≈ ' : ''}
              {r.prepTime.minutes} min
            </span>
          ) : null}
          {open > 0 && (
            <span className="chip bg-saffron-100 text-saffron-700">
              <HelpCircle className="h-3 w-3" /> {open} to confirm
            </span>
          )}
        </div>
      </Link>
    </li>
  );
}

export default function Cookbook() {
  const [recipes, setRecipes] = useState([]);
  const [q, setQ] = useState('');
  const [loaded, setLoaded] = useState(false);

  const [sync, setSync] = useState(getSyncState());

  useEffect(() => {
    setRecipes(listRecipes());
    setLoaded(true);
    const off = onSyncChange(setSync);
    // Pull in recipes saved on the server (for example from another device), then refresh the list.
    syncWithServer().then((r) => r.ok && setRecipes(listRecipes()));
    return off;
  }, []);

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return recipes;
    return recipes.filter(
      (r) =>
        (r.title || '').toLowerCase().includes(term) ||
        (r.contributor || '').toLowerCase().includes(term) ||
        r.ingredients.some((i) => i.name.toLowerCase().includes(term)),
    );
  }, [recipes, q]);

  const savedCount = recipes.filter((r) => r.status === 'saved').length;
  const voices = recipes.filter((r) => r.hasAudio).length;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">Family cookbook</p>
          <h1 className="mt-1 text-3xl sm:text-4xl">Your recipes</h1>
          <p className="mt-2 text-ink-soft">
            {recipes.length
              ? `${savedCount} saved · ${voices} with the original voice kept`
              : 'Nothing here yet. Your first recipe will start your family cookbook.'}
          </p>
        </div>
        <Link to="/record" className="btn-primary self-start sm:self-auto">
          <Mic className="h-4 w-4" /> Record a recipe
        </Link>
      </div>

      {recipes.length > 0 && (
        <div className="relative mt-6 max-w-md">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
          <input
            type="search"
            className="input !pl-11"
            placeholder="Search by dish, person or ingredient"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search recipes"
          />
        </div>
      )}

      {loaded && recipes.length === 0 && (
        <div className="card mt-8 flex flex-col items-center px-6 py-14 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-leaf-100 text-leaf-700">
            <BookOpen className="h-7 w-7" />
          </span>
          <h2 className="mt-5 text-2xl">Start with one recipe</h2>
          <p className="mt-2 max-w-sm text-ink-soft">
            Ask someone to tell you how they cook a favourite dish, and press record.
          </p>
          <Link to="/record" className="btn-primary mt-6">
            <Mic className="h-4 w-4" /> Record the first recipe
          </Link>
        </div>
      )}

      {shown.length > 0 && (
        <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((r) => (
            <RecipeCard key={r.id} r={r} />
          ))}
        </ul>
      )}
      {recipes.length > 0 && shown.length === 0 && <p className="mt-8 text-ink-soft">No recipes match “{q}”.</p>}

      {recipes.length > 0 && (
        <p className="mt-10 flex items-start gap-2 text-xs text-ink-faint">
          <ChefHat className="mt-0.5 h-4 w-4 shrink-0" />
          {sync.state === 'synced'
            ? sync.store === 'dynamodb'
              ? 'Saved recipes are stored in this browser and in Amazon DynamoDB. Original recordings are kept in this browser and on the server.'
              : 'Saved recipes are stored in this browser and in the server’s development storage (a folder on the server machine, not the cloud).'
            : sync.state === 'offline'
              ? 'The server cookbook could not be reached, so recipes are stored only in this browser for now. They will sync when the server is back.'
              : 'Checking the server cookbook…'}
          {' '}There is no sign-in yet, so anyone using this server shares one cookbook.
        </p>
      )}
    </div>
  );
}
