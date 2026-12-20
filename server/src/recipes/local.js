// Local-file recipe store for DEVELOPMENT: one JSON file per recipe in server/data/recipes/ (git-ignored).
// Same interface as dynamo.js: list / get / put / remove.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { isValidRecipeId } from './validate.js';

export function createLocalRecipeStore({ dir }) {
  const file = (familyId, id) => path.join(dir, `${familyId}__${id}.json`);
  return {
    name: 'local',
    async list(familyId) {
      let names = [];
      try {
        names = await fsp.readdir(dir);
      } catch {
        return [];
      }
      const out = [];
      for (const n of names.filter((x) => x.startsWith(`${familyId}__`) && x.endsWith('.json'))) {
        try {
          out.push(JSON.parse(await fsp.readFile(path.join(dir, n), 'utf8')));
        } catch {
          /* skip unreadable */
        }
      }
      return out.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    },
    async get(familyId, id) {
      if (!isValidRecipeId(id)) return null;
      try {
        return JSON.parse(await fsp.readFile(file(familyId, id), 'utf8'));
      } catch {
        return null;
      }
    },
    async put(familyId, recipe) {
      await fsp.mkdir(dir, { recursive: true });
      const next = { ...recipe, updatedAt: Date.now(), createdAt: recipe.createdAt || Date.now() };
      await fsp.writeFile(file(familyId, recipe.id), JSON.stringify(next, null, 2));
      return next;
    },
    async remove(familyId, id) {
      if (!isValidRecipeId(id)) return false;
      const existed = !!(await this.get(familyId, id));
      await fsp.rm(file(familyId, id), { force: true });
      return existed;
    },
  };
}
