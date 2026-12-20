import { HttpError } from '../httpError.js';

export const RECIPE_ID_RE = /^r_[a-z0-9]{6,40}$/;
export const isValidRecipeId = (id) => typeof id === 'string' && RECIPE_ID_RE.test(id);

const MAX_BYTES = 380 * 1024; // DynamoDB items are limited to 400 KB

/** Accept only plain JSON objects of sensible size. We store what the client built; we do not execute or trust it. */
export function validateRecipePayload(id, body) {
  if (!isValidRecipeId(id)) throw new HttpError(400, 'Invalid recipe id.');
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'The recipe must be a JSON object.');
  if (body.id !== id) throw new HttpError(400, 'The recipe id in the body does not match the URL.');
  if (!Array.isArray(body.ingredients) || !Array.isArray(body.steps)) {
    throw new HttpError(400, 'A recipe needs ingredients and steps lists (they may be empty).');
  }
  if (Buffer.byteLength(JSON.stringify(body)) > MAX_BYTES) throw new HttpError(413, 'This recipe is too large to store.');
  return body;
}
