export const mkRecipe = (over = {}) => ({
  id: 'r_testrecipe1',
  status: 'saved',
  title: 'Tomato Rasam',
  language: 'en',
  contributor: 'Paati',
  transcript: 'Heat two spoons of oil. Add mustard seeds. Boil for ten minutes.',
  originalTranscript: 'Heat two spoons of oil. Add mustard seed. Boil for ten minutes.',
  transcriptSource: 'typed',
  processor: 'bedrock',
  prepTime: { minutes: 10, estimated: true, basis: 'adds up only the cooking times mentioned in the steps; prep is not included' },
  servings: null,
  ingredients: [
    { id: 'i1', name: 'oil', qtyText: '2 spoons', status: 'stated', spoken: 'two spoons of oil' },
    { id: 'i2', name: 'mustard seeds', qtyText: null, status: 'missing', spoken: null },
  ],
  steps: [
    { id: 's1', text: 'Heat two spoons of oil.', timerSeconds: null, timeText: null },
    { id: 's2', text: 'Add mustard seeds.', timerSeconds: null, timeText: null },
    { id: 's3', text: 'Boil for ten minutes.', timerSeconds: 600, timeText: '10 min' },
  ],
  clarifications: [
    { id: 'c1', type: 'quantity', ref: 'i2', question: 'How much mustard seeds is used? No amount was mentioned.', suggestion: 'Often about 1 tsp', answer: null, resolved: false },
  ],
  aiSuggestions: [{ id: 'a1', text: 'Rasam tastes better the next day.' }],
  hasAudio: false,
  translations: {},
  ...over,
});
