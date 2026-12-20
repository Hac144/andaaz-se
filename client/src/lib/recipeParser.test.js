import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRecipe, detectTime, openQuestions, latinRatio } from './recipeParser.js';

const SAMPLE =
  "This is my grandmother's tomato rasam. First heat two spoons of oil. Add one teaspoon mustard seeds and curry leaves. " +
  'Then add 3 chopped tomatoes and a little tamarind. Add salt to taste and boil for 10 minutes. ' +
  'Then add rasam powder and let it simmer. Serve with rice.';

test('detectTime reads stated durations and ranges', () => {
  assert.equal(detectTime('boil for 10 minutes').seconds, 600);
  assert.equal(detectTime('cook 2-3 minutes').isRange, true);
  assert.equal(detectTime('fry till golden'), null);
});

test('stated quantities are kept as spoken', () => {
  const r = parseRecipe(SAMPLE);
  const oil = r.ingredients.find((i) => i.name === 'oil');
  assert.ok(oil, 'oil found');
  assert.equal(oil.status, 'stated');
  assert.match(oil.qtyText, /^2 spoons/);
});

test('missing quantities are flagged, never invented', () => {
  const r = parseRecipe(SAMPLE);
  const leaves = r.ingredients.find((i) => i.name === 'curry leaves');
  assert.equal(leaves.status, 'missing');
  assert.equal(leaves.qtyText, null);
  assert.ok(r.clarifications.some((c) => c.type === 'quantity' && c.ref === leaves.id));
});

test('vague amounts trigger a question', () => {
  const r = parseRecipe(SAMPLE);
  const tam = r.ingredients.find((i) => i.name === 'tamarind');
  assert.equal(tam.status, 'vague');
  assert.ok(r.clarifications.some((c) => c.ref === tam.id));
});

test('salt to taste is accepted as stated', () => {
  const r = parseRecipe(SAMPLE);
  assert.equal(r.ingredients.find((i) => i.name === 'salt').qtyText, 'to taste');
});

test('untimed cooking step asks how long', () => {
  const r = parseRecipe(SAMPLE);
  assert.ok(r.clarifications.some((c) => c.type === 'timing' && /simmer/i.test(c.question)));
});

test('timed step carries a timer', () => {
  const r = parseRecipe(SAMPLE);
  assert.ok(r.steps.some((s) => s.timerSeconds === 600));
});

test('title is detected from the intro', () => {
  assert.match(parseRecipe(SAMPLE).title, /rasam/i);
});

test('serve-with items do not demand a quantity', () => {
  const r = parseRecipe(SAMPLE);
  assert.ok(!r.clarifications.some((c) => /How much rice/.test(c.question)));
});

test('non-Latin script is not pretended to be parsed', () => {
  const r = parseRecipe('முதலில் எண்ணெய் ஊற்றி கடுகு போடவும். பிறகு தக்காளி சேர்க்கவும்.');
  assert.equal(r.needsAi, true);
  assert.equal(r.ingredients.length, 0);
  assert.ok(r.steps.length >= 1);
  assert.equal(latinRatio('hello') , 1);
});

test('empty transcript yields an empty recipe', () => {
  const r = parseRecipe('');
  assert.equal(r.steps.length, 0);
  assert.equal(openQuestions(r), 0);
});

test('no total time is invented without any stated time', () => {
  const r = parseRecipe('Make tea. Add milk and sugar.');
  assert.equal(r.prepTime.minutes, null);
});
