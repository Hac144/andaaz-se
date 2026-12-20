import test from 'node:test';
import assert from 'node:assert/strict';
import {
  asciiDigits, extractJson, normText, normalizeStructured, normalizeTranslation, quoteInTranscript, translationPayload,
} from '../src/ai/recipeAi.js';

const EN = "This is my grandmother's tomato rasam. First heat two spoons of oil. Add mustard seeds and curry leaves. Add a little tamarind and boil for ten minutes. Serve with rice.";
const TA = 'முதலில் இரண்டு ஸ்பூன் எண்ணெய் ஊற்றி கடுகு போடவும். பிறகு பத்து நிமிடம் கொதிக்க விடவும்.';

const goodModel = () => ({
  dishName: 'Tomato Rasam', dishNameSpoken: 'my grandmother\'s tomato rasam',
  servings: null, servingsSpoken: null, totalTimeMinutes: null, totalTimeSpoken: null,
  ingredients: [
    { name: 'oil', qtyText: '2 spoons', status: 'stated', spoken: 'two spoons of oil', accompaniment: false },
    { name: 'mustard seeds', qtyText: null, status: 'missing', spoken: null, accompaniment: false },
    { name: 'tamarind', qtyText: 'a little', status: 'vague', spoken: 'a little tamarind', accompaniment: false },
    { name: 'rice', qtyText: null, status: 'missing', spoken: null, accompaniment: true },
  ],
  steps: [
    { text: 'Heat two spoons of oil.', timerSeconds: null, timeText: null, timeSpoken: null },
    { text: 'Add a little tamarind and boil for ten minutes.', timerSeconds: 600, timeText: '10 min', timeSpoken: 'ten minutes' },
  ],
  clarifications: [{ type: 'quantity', ingredientIndex: 1, stepIndex: null, question: 'How much mustard seeds?', suggestion: 'Often about 1 tsp' }],
  aiSuggestions: ['Rasam tastes better the next day.'],
});

test('quote matching ignores case/punctuation and works for Indic scripts', () => {
  assert.ok(quoteInTranscript('Two Spoons, of oil', EN));
  assert.ok(quoteInTranscript('பத்து நிமிடம்', TA));
  assert.ok(!quoteInTranscript('three spoons of oil', EN));
  assert.ok(!quoteInTranscript('', EN));
  // partial words must not match ("ten" inside "tentacle")
  assert.ok(!quoteInTranscript('tomato ras', EN));
  assert.equal(normText('பத்து, நிமிடம்.'), 'பத்து நிமிடம்');
});

test('Indic digits are converted to ASCII', () => {
  assert.equal(asciiDigits('२ कप ३०'), '2 कप 30');
  assert.equal(asciiDigits('௨ கப்'), '2 கப்');
  assert.equal(asciiDigits('10 min'), '10 min');
});

test('a faithful model output is accepted and keeps spoken quotes', () => {
  const { recipe, report } = normalizeStructured(goodModel(), EN, { modelId: 'm' });
  assert.equal(report.downgraded.length, 0);
  assert.equal(recipe.title, 'Tomato Rasam');
  assert.equal(recipe.processor, 'bedrock');
  const oil = recipe.ingredients.find((i) => i.name === 'oil');
  assert.equal(oil.status, 'stated');
  assert.equal(oil.qtyText, '2 spoons');
  assert.equal(oil.spoken, 'two spoons of oil');
  assert.equal(recipe.steps[1].timerSeconds, 600);
  assert.equal(recipe.prepTime.estimated, true); // only summed from stated step times, labelled as estimate
});

test('missing amounts become questions; the AI suggestion stays separate from the amount', () => {
  const { recipe } = normalizeStructured(goodModel(), EN);
  const seeds = recipe.ingredients.find((i) => i.name === 'mustard seeds');
  assert.equal(seeds.qtyText, null);
  const q = recipe.clarifications.find((c) => c.ref === seeds.id);
  assert.ok(q);
  assert.equal(q.suggestion, 'Often about 1 tsp');
  assert.equal(seeds.qtyText, null, 'suggestion must never become the amount');
  assert.equal(recipe.aiSuggestions.length, 1);
});

test('accompaniments ("serve with rice") need no amount question', () => {
  const { recipe } = normalizeStructured(goodModel(), EN);
  const rice = recipe.ingredients.find((i) => i.name === 'rice');
  assert.ok(!recipe.clarifications.some((c) => c.ref === rice.id));
});

test('HALLUCINATION: an amount whose quote is not in the recording is downgraded to missing', () => {
  const lie = goodModel();
  lie.ingredients[1] = { name: 'mustard seeds', qtyText: '1 tsp', status: 'stated', spoken: 'one teaspoon mustard seeds', accompaniment: false };
  const { recipe, report } = normalizeStructured(lie, EN);
  const seeds = recipe.ingredients.find((i) => i.name === 'mustard seeds');
  assert.equal(seeds.status, 'missing');
  assert.equal(seeds.qtyText, null);
  assert.equal(seeds.spoken, null);
  assert.ok(report.downgraded.length >= 1);
  assert.ok(recipe.clarifications.some((c) => c.type === 'quantity' && c.ref === seeds.id), 'and a question is asked instead');
});

test('HALLUCINATION: a real quote with a changed number is not accepted as stated', () => {
  const lie = goodModel();
  lie.ingredients[0].qtyText = '5 spoons'; // speaker said two
  const { recipe, report } = normalizeStructured(lie, EN);
  const oil = recipe.ingredients.find((i) => i.name === 'oil');
  assert.equal(oil.status, 'vague');
  assert.equal(oil.qtyText, 'two spoons of oil'); // falls back to the speaker's own words
  assert.ok(report.downgraded.length >= 1);
});

test('HALLUCINATION: invented timer, servings and total time are dropped', () => {
  const lie = goodModel();
  lie.steps[0] = { text: 'Heat oil.', timerSeconds: 120, timeText: '2 min', timeSpoken: 'two minutes' };
  lie.servings = 4; lie.servingsSpoken = 'serves four';
  lie.totalTimeMinutes = 30; lie.totalTimeSpoken = 'ready in thirty minutes';
  const { recipe } = normalizeStructured(lie, EN);
  assert.equal(recipe.steps[0].timerSeconds, null);
  assert.equal(recipe.servings, null);
  assert.equal(recipe.prepTime.estimated, true);
  assert.notEqual(recipe.prepTime.minutes, 30);
});

test('HALLUCINATION: a dish name the speaker never said is not used; the user is asked', () => {
  const lie = goodModel();
  lie.dishName = 'Royal Chettinad Rasam'; lie.dishNameSpoken = 'royal chettinad rasam';
  const { recipe } = normalizeStructured(lie, EN);
  assert.equal(recipe.title, null);
  assert.ok(recipe.clarifications.some((c) => c.type === 'title'));
});

test('Tamil: a quote found in Tamil speech is accepted', () => {
  const raw = {
    dishName: null, ingredients: [
      { name: 'எண்ணெய்', qtyText: '2 ஸ்பூன்', status: 'stated', spoken: 'இரண்டு ஸ்பூன் எண்ணெய்', accompaniment: false },
      { name: 'கடுகு', qtyText: null, status: 'missing', spoken: null, accompaniment: false },
    ],
    steps: [{ text: 'பத்து நிமிடம் கொதிக்க விடவும்.', timerSeconds: 600, timeText: '10 நிமிடம்', timeSpoken: 'பத்து நிமிடம்' }],
    clarifications: [], aiSuggestions: [],
  };
  const { recipe, report } = normalizeStructured(raw, TA);
  assert.equal(report.downgraded.length, 0);
  assert.equal(recipe.ingredients[0].status, 'stated');
  assert.equal(recipe.steps[0].timerSeconds, 600);
  assert.ok(recipe.clarifications.some((c) => c.type === 'quantity'), 'கடுகு gets a question');
});

test('junk input is handled: empty arrays, wrong types, huge lists', () => {
  const { recipe } = normalizeStructured({ ingredients: 'x', steps: null }, 'hello');
  assert.equal(recipe.steps.length, 0);
  assert.ok(recipe.warnings.includes('no-steps-detected'));
  assert.throws(() => normalizeStructured(null, 'x'));
  const big = { ingredients: Array.from({ length: 500 }, (_, i) => ({ name: `i${i}`, status: 'missing' })), steps: [] };
  assert.ok(normalizeStructured(big, 'x').recipe.ingredients.length <= 60);
});

test('extractJson copes with fences, chatter and braces inside strings', () => {
  assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJson('Sure! Here you go: {"a":"x}y","b":{"c":2}} hope that helps'), { a: 'x}y', b: { c: 2 } });
  assert.throws(() => extractJson('no json here'));
  assert.throws(() => extractJson('{"a": 1'));
});

// ------------------------------------------------------------ translation ---

const RECIPE = {
  language: 'en', title: 'Tomato Rasam',
  ingredients: [{ id: 'i1', name: 'oil', qtyText: '2 spoons' }, { id: 'i2', name: 'curry leaves', qtyText: null }],
  steps: [{ id: 's1', text: 'Boil for 10 minutes.' }, { id: 's2', text: 'Serve hot.' }],
};
const goodTr = () => ({
  title: 'தக்காளி ரசம்',
  ingredients: [{ id: 'i1', name: 'எண்ணெய்', qtyText: '2 ஸ்பூன்' }, { id: 'i2', name: 'கறிவேப்பிலை', qtyText: '3 கொத்து' }],
  steps: [{ id: 's1', text: '10 நிமிடம் கொதிக்க விடவும்.' }, { id: 's2', text: 'சூடாக பரிமாறவும்.' }],
});

test('translation: ids preserved, numbers verified, null amounts stay null', () => {
  const t = normalizeTranslation(goodTr(), RECIPE);
  assert.equal(t.ingredients[0].id, 'i1');
  assert.equal(t.ingredients[1].qtyText, null, 'model tried to add an amount where none existed');
  assert.equal(t.steps.length, 2);
});

test('translation: a changed number is rejected', () => {
  const bad = goodTr();
  bad.steps[0].text = '15 நிமிடம் கொதிக்க விடவும்.';
  assert.throws(() => normalizeTranslation(bad, RECIPE), /changed a number/);
  const bad2 = goodTr();
  bad2.ingredients[0].qtyText = '3 ஸ்பூன்';
  assert.throws(() => normalizeTranslation(bad2, RECIPE), /changed an amount/);
});

test('translation: Indic digits count as the same number', () => {
  const ok = goodTr();
  ok.steps[0].text = '௧௦ நிமிடம் கொதிக்க விடவும்.'; // Tamil digits for 10
  assert.doesNotThrow(() => normalizeTranslation(ok, RECIPE));
});

test('translation: a dropped ingredient or step is rejected', () => {
  const a = goodTr(); a.ingredients.pop();
  assert.throws(() => normalizeTranslation(a, RECIPE), /missing ingredient/);
  const b = goodTr(); b.steps.pop();
  assert.throws(() => normalizeTranslation(b, RECIPE), /missing step 2/);
});

test('translationPayload sends only what is needed', () => {
  const p = translationPayload({ ...RECIPE, transcript: 'SECRET FAMILY TALK', contributor: 'Paati' });
  assert.deepEqual(Object.keys(p).sort(), ['ingredients', 'steps', 'title']);
});

test('translation numbers: words in the source may become digits, but numbers may not be invented or lost', () => {
  const r = { language: 'en', title: 'T', ingredients: [], steps: [{ id: 's1', text: 'Boil for ten minutes.' }, { id: 's2', text: 'Wait 5 minutes.' }] };
  const ok = { title: 'T', ingredients: [], steps: [{ id: 's1', text: '10 நிமிடம்' }, { id: 's2', text: '5 நிமிடம்' }] };
  assert.doesNotThrow(() => normalizeTranslation(ok, r));
  const invented = { title: 'T', ingredients: [], steps: [{ id: 's1', text: '12 நிமிடம்' }, { id: 's2', text: '5 நிமிடம்' }] };
  assert.throws(() => normalizeTranslation(invented, r), /step 1/);
  const lost = { title: 'T', ingredients: [], steps: [{ id: 's1', text: '10 நிமிடம்' }, { id: 's2', text: 'ஐந்து நிமிடம்' }] };
  assert.throws(() => normalizeTranslation(lost, r), /step 2/);
});
