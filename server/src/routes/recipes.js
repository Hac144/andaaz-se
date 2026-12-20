import { Router } from 'express';
import { validateRecipePayload, isValidRecipeId } from '../recipes/validate.js';
import { HttpError } from '../httpError.js';

// GET /api/recipes, GET/PUT/DELETE /api/recipes/:id
// One shared cookbook per deployment (familyId from config). There is NO sign-in yet:
// do not expose this server to the public internet. See README "Limitations".
export function createRecipesRouter({ recipes, storage, familyId }) {
  const router = Router();

  router.get('/', async (_req, res, next) => {
    try {
      res.json({ recipes: await recipes.list(familyId), store: recipes.name });
    } catch (e) {
      next(e);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const r = isValidRecipeId(req.params.id) ? await recipes.get(familyId, req.params.id) : null;
      if (!r) throw new HttpError(404, 'Recipe not found.');
      res.json({ recipe: r });
    } catch (e) {
      next(e);
    }
  });

  router.put('/:id', async (req, res, next) => {
    try {
      const body = validateRecipePayload(req.params.id, req.body);
      res.json({ recipe: await recipes.put(familyId, body), store: recipes.name });
    } catch (e) {
      next(e);
    }
  });

  router.delete('/:id', async (req, res, next) => {
    try {
      if (!isValidRecipeId(req.params.id)) throw new HttpError(404, 'Recipe not found.');
      const existing = await recipes.get(familyId, req.params.id);
      if (!existing) throw new HttpError(404, 'Recipe not found.');
      await recipes.remove(familyId, req.params.id);
      // The recipe owns its original recording: remove it too (best effort).
      const audioId = existing.serverAudio?.id;
      if (audioId) await storage.remove(audioId).catch(() => {});
      res.json({ deleted: true, id: req.params.id });
    } catch (e) {
      next(e);
    }
  });

  return router;
}
