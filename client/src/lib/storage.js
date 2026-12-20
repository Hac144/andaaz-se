// Local-first persistence with write-through sync to the server.
//  - Recipes (small JSON)      -> localStorage (instant, works offline) AND the server's recipe
//                                 store (local file in development, Amazon DynamoDB on AWS)
//  - Original voice recordings -> IndexedDB in this browser AND the server's audio store
//                                 (local disk in development, Amazon S3 on AWS)
//
// The rest of the app calls only these functions. Syncing is best-effort: if the
// server is unreachable the recipe is still saved in this browser and pushed later.

import { deleteServerAudio, deleteServerRecipe, fetchServerRecipes, putServerRecipe } from './api.js';

const RECIPES_KEY = 'andaazse.recipes.v1';
const DB_NAME = 'andaazse-audio';
const STORE = 'recordings';

// ------------------------------------------------------------ recipes ------

function readAll() {
  try {
    const raw = localStorage.getItem(RECIPES_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function writeAll(list) {
  try {
    localStorage.setItem(RECIPES_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false; // storage full or blocked
  }
}

export function listRecipes() {
  return readAll().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export function getRecipe(id) {
  return readAll().find((r) => r.id === id) || null;
}

export function saveRecipe(recipe) {
  const list = readAll();
  const now = Date.now();
  const next = { ...recipe, updatedAt: now, createdAt: recipe.createdAt || now };
  const i = list.findIndex((r) => r.id === recipe.id);
  if (i >= 0) list[i] = next;
  else list.push(next);
  const ok = writeAll(list);
  if (ok) schedulePush(next);
  return ok ? next : null;
}

export async function deleteRecipe(id) {
  const serverId = getRecipe(id)?.serverAudio?.id;
  clearTimeout(pushTimers.get(id));
  pushTimers.delete(id);
  writeAll(readAll().filter((r) => r.id !== id));
  await deleteAudio(id).catch(() => {});
  // The server removes the recipe AND its original recording; fall back to deleting the audio alone.
  const removed = await deleteServerRecipe(id);
  if (!removed && serverId) await deleteServerAudio(serverId);
}

// ---------------------------------------------------- server sync (best-effort) ----

const pushTimers = new Map();
const syncListeners = new Set();
let lastSync = { state: 'unknown', store: null, at: 0 }; // unknown | synced | offline

export const getSyncState = () => lastSync;
export const onSyncChange = (fn) => {
  syncListeners.add(fn);
  return () => syncListeners.delete(fn);
};
const setSync = (patch) => {
  lastSync = { ...lastSync, ...patch, at: Date.now() };
  syncListeners.forEach((fn) => fn(lastSync));
};

/** Only recipes the user has saved go to the cookbook on the server (drafts stay local). */
function schedulePush(recipe) {
  if (recipe.status !== 'saved') return;
  clearTimeout(pushTimers.get(recipe.id));
  pushTimers.set(
    recipe.id,
    setTimeout(async () => {
      pushTimers.delete(recipe.id);
      try {
        const res = await putServerRecipe(getRecipe(recipe.id) || recipe);
        setSync({ state: 'synced', store: res.store });
      } catch {
        setSync({ state: 'offline' });
      }
    }, 500),
  );
}

/**
 * Merge the server's cookbook into this browser, and push any saved recipes the
 * server does not have yet. Newest edit wins. Returns what happened.
 */
export async function syncWithServer() {
  const remote = await fetchServerRecipes();
  if (!remote) {
    setSync({ state: 'offline' });
    return { ok: false, added: 0, pushed: 0 };
  }
  const local = readAll();
  const byId = new Map(local.map((r) => [r.id, r]));
  let added = 0;
  const remoteIds = new Set();
  for (const sr of remote.recipes || []) {
    remoteIds.add(sr.id);
    const mine = byId.get(sr.id);
    if (!mine) {
      byId.set(sr.id, sr);
      added += 1;
    } else if ((sr.updatedAt || 0) > (mine.updatedAt || 0)) {
      byId.set(sr.id, { ...sr, hasAudio: sr.hasAudio || mine.hasAudio });
      added += 1;
    }
  }
  if (added) writeAll([...byId.values()]);
  let pushed = 0;
  for (const r of local) {
    if (r.status === 'saved' && !remoteIds.has(r.id)) {
      try {
        await putServerRecipe(r);
        pushed += 1;
      } catch {
        /* try again next time */
      }
    }
  }
  setSync({ state: 'synced', store: remote.store });
  return { ok: true, added, pushed };
}

export function newId() {
  return `r_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

// -------------------------------------------------------------- audio ------

function openDb() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('IndexedDB not available'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function putAudio(id, blob) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put({ blob, type: blob.type, size: blob.size }, id);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAudio(id) {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(id);
      req.onsuccess = () => resolve(req.result ? req.result.blob : null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteAudio(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

// ----------------------------------------------------- export / sharing -----

export function recipeToText(r) {
  const lines = [];
  lines.push(r.title || 'Untitled recipe');
  if (r.contributor) lines.push(`Told by ${r.contributor}`);
  lines.push('');
  if (r.ingredients?.length) {
    lines.push('INGREDIENTS');
    for (const i of r.ingredients) {
      lines.push(`- ${i.qtyText ? i.qtyText + ' ' : ''}${i.name}${i.qtyText ? '' : ' (amount not specified)'}`);
    }
    lines.push('');
  }
  if (r.steps?.length) {
    lines.push('STEPS');
    r.steps.forEach((s, n) => lines.push(`${n + 1}. ${s.text}`));
    lines.push('');
  }
  const open = (r.clarifications || []).filter((c) => !c.resolved);
  if (open.length) {
    lines.push('STILL TO CONFIRM');
    open.forEach((c) => lines.push(`- ${c.question}`));
    lines.push('');
  }
  lines.push('Saved with Andaaz Se');
  return lines.join('\n');
}
