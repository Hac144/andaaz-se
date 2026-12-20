import { config } from '../config.js';
import { createLocalRecipeStore } from './local.js';
import { createDynamoRecipeStore } from './dynamo.js';

export function getRecipeStore(name = config.recipeStore, opts = {}) {
  if (name === 'dynamodb') return createDynamoRecipeStore(opts);
  return createLocalRecipeStore({ dir: opts.dir || config.recipeDir });
}
