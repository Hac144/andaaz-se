/**
 * Local, rule-based recipe structuring — the TEMPORARY FALLBACK used until
 * Amazon Bedrock is connected (see server/src/providers).
 *
 * Principles
 *  - Never invent information. A quantity is only recorded if it was spoken.
 *  - Anything missing or vague becomes a clarification question.
 *  - Honest limits: this works on English text (plus a few romanised kitchen
 *    words). Text in other scripts is NOT structured automatically; the result
 *    says so (needsAi: true) and the user can edit it by hand.
 *
 * Pure JS with no browser APIs, so it is unit-testable with `node --test`.
 */

// ---------------------------------------------------------------- lexicon --

// Ingredients we recognise. Names are kept as spoken — no translation claims.
const INGREDIENTS = [
  // spices & aromatics
  'curry leaves', 'curry leaf', 'mustard seeds', 'mustard seed', 'mustard', 'cumin seeds', 'cumin powder', 'cumin',
  'turmeric powder', 'turmeric', 'asafoetida', 'asafetida', 'hing', 'fenugreek seeds', 'fenugreek', 'methi',
  'coriander powder', 'coriander leaves', 'coriander', 'red chilli powder', 'chilli powder', 'chili powder',
  'dry red chillies', 'dry red chilli', 'green chillies', 'green chilli', 'green chili', 'red chilli', 'red chili',
  'chillies', 'chilli', 'chili', 'black pepper', 'pepper', 'garam masala', 'sambar powder', 'rasam powder',
  'biryani masala', 'curry powder', 'cardamom', 'cinnamon', 'bay leaf', 'saffron', 'garlic', 'ginger', 'mint',
  'fennel seeds', 'fennel', 'poppy seeds', 'sesame seeds', 'sesame',
  // pantry
  'salt', 'sugar', 'jaggery', 'tamarind', 'vinegar', 'soy sauce', 'baking soda', 'baking powder', 'yeast',
  'oil', 'coconut oil', 'sesame oil', 'ghee', 'butter', 'water', 'milk', 'curd', 'yogurt', 'yoghurt', 'cream',
  'cheese', 'paneer', 'egg', 'coconut', 'cashews', 'cashew', 'peanuts', 'peanut', 'raisins', 'almonds',
  // grains, flours, lentils
  'basmati rice', 'rice', 'toor dal', 'moong dal', 'urad dal', 'chana dal', 'masoor dal', 'dal', 'lentils',
  'wheat flour', 'rice flour', 'flour', 'atta', 'besan', 'semolina', 'rava', 'poha', 'vermicelli', 'noodles',
  'pasta', 'bread',
  // vegetables & protein
  'tomato', 'onion', 'potato', 'carrot', 'beans', 'peas', 'brinjal', 'eggplant', 'spinach', 'cabbage',
  'cauliflower', 'capsicum', 'cucumber', 'pumpkin', 'beetroot', 'drumstick', 'lemon', 'lime', 'banana',
  'chicken', 'mutton', 'fish', 'prawns',
  // romanised Hindi / Tamil kitchen words (recognised as spoken, not translated)
  'haldi', 'jeera', 'namak', 'pyaz', 'tamatar', 'imli', 'adrak', 'lehsun', 'mirch', 'dhaniya', 'kadi patta',
  'rai', 'gur', 'chawal', 'dahi', 'doodh', 'paani', 'tel', 'nimbu', 'aloo',
  'puli', 'manjal', 'uppu', 'ennai', 'vengayam', 'thakkali', 'kadugu', 'jeeragam', 'perungayam', 'milagai',
  'poondu', 'inji', 'kariveppilai',
];

// Longest first so "green chilli" wins over "chilli".
const ING_SORTED = [...new Set(INGREDIENTS)].sort((a, b) => b.length - a.length);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ING_RE = new RegExp(`\\b(${ING_SORTED.map(escapeRe).join('|')})(?:e?s)?\\b`, 'gi');

// Normalise plural/variant spellings to one display name.
const CANONICAL = {
  'curry leaf': 'curry leaves', 'mustard seed': 'mustard seeds', cashews: 'cashew', peanuts: 'peanut',
  'chillies': 'chilli', 'green chillies': 'green chilli', 'green chili': 'green chilli', 'dry red chillies': 'dry red chilli',
  'red chili': 'red chilli', 'chili': 'chilli', 'chili powder': 'chilli powder', asafetida: 'asafoetida',
  yoghurt: 'yogurt', 'red chilli powder': 'red chilli powder',
};

const NUMBER_WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
};
const NUM_TOKEN =
  '(?:\\d+\\s+\\d\\/\\d|\\d+\\/\\d+|\\d+(?:\\.\\d+)?|one and (?:a )?half|half(?: an?)?|quarter(?: of an?)?|' +
  Object.keys(NUMBER_WORDS).join('|') + '|an?)';
const UNIT =
  '(?:cups?|tbsp|tablespoons?|tsp|teaspoons?|spoons?|glass(?:es)?|katori|bowls?|handfuls?|pinch(?:es)?|dash(?:es)?|' +
  'g|grams?|kg|kilograms?|ml|millilitres?|milliliters?|litres?|liters?|cloves?|pieces?|sprigs?|inch(?:es)?|' +
  'pods?|sticks?|stalks?|slices?|nos?)';
const ADJECTIVES =
  '(?:small|medium|large|big|ripe|fresh|raw|chopped|crushed|sliced|ground|whole|dry|dried|finely|roughly|' +
  'thick|thin|hot|cold|warm|boiled|cooked|roasted|grated|diced|minced|tender|soaked|the)';

// A quantity must sit directly in front of the ingredient it measures.
const QTY_RE = new RegExp(
  `((?:${NUM_TOKEN}\\s*(?:-|–|to)\\s*)?${NUM_TOKEN})\\s*(${UNIT})?\\s*(?:of\\s+)?(?:${ADJECTIVES}\\s+)*$`,
  'i',
);
// Size comparisons and "a little" style phrases are unclear on purpose: we ask.
const SIZE_RE = /\b((?:a|one)\s+(?:lemon|gooseberry|walnut|marble|golf ball|tennis ball|egg)[- ]?(?:sized?|size)(?:\s+(?:ball|piece|portion|amount))?)\s*(?:of\s+)?(?:\w+\s+)?$/i;
const VAGUE_BEFORE_RE =
  /\b(a little|a bit of|a bit|a few|few|some|little|enough|plenty of|lots of|a good amount of|thoda sa|thoda|thodi|konjam)\s+(?:of\s+)?(?:\w+\s+)?$/i;
const TO_TASTE_AFTER_RE = /^\s*(?:\w+\s+)?(to taste|as needed|as required|as per taste|as you like)/i;
const VAGUE_AFTER_RE = /^\s*(?:,?\s*)?(a little|a bit|as much as needed|as much as you like)/i;

// ----------------------------------------------------------------- steps ---

const COOK_VERBS = [
  'heat', 'boil', 'add', 'fry', 'saute', 'sauté', 'simmer', 'cook', 'mix', 'stir', 'grind', 'chop', 'cut', 'slice',
  'soak', 'wash', 'rinse', 'roast', 'bake', 'steam', 'temper', 'season', 'mash', 'squeeze', 'pour', 'switch off',
  'turn off', 'put', 'take', 'keep', 'cover', 'let', 'rest', 'serve', 'garnish', 'knead', 'roll', 'whisk', 'blend',
  'strain', 'drain', 'wait', 'sprinkle', 'toss', 'flip', 'grate', 'peel', 'marinate', 'crush', 'pressure cook',
  'break', 'beat', 'fold', 'press', 'spread', 'place', 'transfer', 'remove', 'dry', 'cool', 'check', 'taste',
];
const VERB_RE = new RegExp(`\\b(${COOK_VERBS.map(escapeRe).join('|')})\\b`, 'i');
// Verbs where "how long?" really matters.
const TIMED_VERB_RE = /\b(boil|simmer|fry|saute|sauté|roast|cook|steam|bake|pressure cook|marinate|soak|rest)\b/i;
const CUE_RE = /\b(until|till|when|once|as soon as|after it|splutter|crackle|golden|brown|translucent|thickens?|foam|smell|aroma|texture|consistency|soft|tender|whistles?|done)\b/i;
const WHISTLE_RE = /\b(\d+|one|two|three|four|five|six|a)\s+whistles?\b/i;
const VAGUE_TIME_RE = /\bfor\s+(?:some time|a while|a bit|a little while|some minutes|a few minutes|sometime)\b/i;
const LEADERS_RE = /^(?:(?:first|firstly|then|next|now|after that|afterwards|finally|and|so|okay|ok)\b[,\s]*)+/i;

const TIME_UNIT = '(seconds?|secs?|minutes?|mins?|hours?|hrs?)';
const TIME_RANGE_RE = new RegExp(`\\b(\\d+(?:\\.\\d+)?)\\s*(?:-|–|to)\\s*(\\d+(?:\\.\\d+)?)\\s*${TIME_UNIT}\\b`, 'i');
const TIME_RE = new RegExp(`\\b(\\d+(?:\\.\\d+)?|${Object.keys(NUMBER_WORDS).join('|')}|half an?|an?)\\s*${TIME_UNIT}\\b`, 'i');

function unitToSeconds(unit) {
  const u = unit.toLowerCase();
  if (u.startsWith('h')) return 3600;
  if (u.startsWith('m')) return 60;
  return 1;
}

/** Find a stated duration in text. Returns { seconds, text, isRange } or null. */
export function detectTime(text) {
  if (!text) return null;
  const range = text.match(TIME_RANGE_RE);
  if (range) {
    const lo = parseFloat(range[1]);
    const hi = parseFloat(range[2]);
    const mult = unitToSeconds(range[3]);
    const label = mult === 3600 ? 'hr' : mult === 60 ? 'min' : 'sec';
    return { seconds: Math.round(lo * mult), text: `${lo}–${hi} ${label}`, isRange: true };
  }
  const m = text.match(TIME_RE);
  if (!m) return null;
  const raw = m[1].toLowerCase();
  let n;
  if (raw.startsWith('half')) n = 0.5;
  else if (raw === 'a' || raw === 'an') n = 1;
  else if (NUMBER_WORDS[raw] != null) n = NUMBER_WORDS[raw];
  else n = parseFloat(raw);
  // "a minute"/"an hour" are fine, but plain "a" + unit-like words elsewhere are not stated times.
  const mult = unitToSeconds(m[2]);
  const label = mult === 3600 ? 'hr' : mult === 60 ? 'min' : 'sec';
  return { seconds: Math.round(n * mult), text: `${n === 0.5 ? '½' : n} ${label}`, isRange: false };
}

// ------------------------------------------------------------------ utils ---

const FRACTIONS = { half: '½', quarter: '¼', '1/2': '½', '1/4': '¼', '3/4': '¾', '1/3': '⅓', '2/3': '⅔' };

function normaliseNumberText(raw) {
  let t = raw.trim().toLowerCase();
  t = t.replace(/^an?$/, '1');
  t = t.replace(/^one and (?:a )?half$/, '1½');
  t = t.replace(/^half(?: an?)?$/, '½').replace(/^quarter(?: of an?)?$/, '¼');
  t = t.replace(/\b(\d+)\s+1\/2\b/, '$Q1½').replace(/\$Q/g, '');
  for (const [k, v] of Object.entries(FRACTIONS)) if (t === k) t = v;
  t = t.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty)\b/g, (w) => String(NUMBER_WORDS[w]));
  return t.replace(/\s*(?:-|–|to)\s*/g, '–');
}

function tidyUnit(unit, numText) {
  if (!unit) return '';
  let u = unit.toLowerCase();
  const plural = !/^(1|½|¼|1½)$/.test(numText) && !numText.includes('–') ? true : false;
  const base = u.replace(/(es|s)$/, '');
  if (['cup', 'glass', 'bowl', 'handful', 'pinch', 'dash', 'clove', 'piece', 'sprig', 'pod', 'stick', 'stalk', 'slice', 'inch'].includes(base) ||
      ['glasses', 'handfuls', 'pinches', 'dashes', 'inches'].includes(u)) {
    // keep as spoken; only normalise obvious plurals for readability
    return u;
  }
  return plural ? u : u;
}

function titleCase(s) {
  return s.replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

function capitalise(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

let counter = 0;
const nid = (p) => `${p}${(++counter).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** Rough script check: is this text mostly Latin letters? */
export function latinRatio(text) {
  const letters = text.match(/\p{L}/gu) || [];
  if (!letters.length) return 1;
  const latin = text.match(/\p{Script=Latin}/gu) || [];
  return latin.length / letters.length;
}

/** Which language's script dominates the text? Used for read-aloud voice choice. */
export function detectScriptLang(text) {
  const counts = {
    ta: (text.match(/\p{Script=Tamil}/gu) || []).length,
    hi: (text.match(/\p{Script=Devanagari}/gu) || []).length,
    te: (text.match(/\p{Script=Telugu}/gu) || []).length,
    ml: (text.match(/\p{Script=Malayalam}/gu) || []).length,
    en: (text.match(/\p{Script=Latin}/gu) || []).length,
  };
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

function splitSentences(text) {
  const cleaned = text
    .replace(/\r/g, '\n')
    .replace(/(\d)\.(\d)/g, '$1<DOT>$2')
    .replace(/\b(then|after that|afterwards|next)\b(?=\s)/gi, (m) => `\n${m}`);
  return cleaned
    .split(/[.!?।\n]+/)
    .map((s) => s.replace(/<DOT>/g, '.').trim())
    .filter((s) => s.length > 1);
}

// --------------------------------------------------------------- the parser -

const TITLE_RE =
  /\b(?:recipe for|how to make|making|make|cooking|this is|these are)\s+(?:my\s+|our\s+|the\s+)?(?:[\w']+'s?\s+)?([a-z][a-z \-']{2,38}?)(?:\s+recipe)?\s*(?:[.,!:]|$)/i;
const TITLE_STOP = new Set(['it', 'this', 'that', 'something', 'food', 'dish', 'them', 'one', 'sure', 'the recipe', 'recipe']);

function findTitle(sentences) {
  for (const s of sentences.slice(0, 3)) {
    const m = s.match(TITLE_RE);
    if (m) {
      const t = m[1].trim().replace(/\s+(today|now|here)$/i, '');
      if (t.length >= 3 && !TITLE_STOP.has(t.toLowerCase()) && t.split(' ').length <= 5) {
        // The sentence must not itself be a cooking instruction ("make a paste").
        return { title: titleCase(t), sentence: s };
      }
    }
  }
  return null;
}

/**
 * @param {string} transcript   text exactly as spoken/typed
 * @param {{language?: string}} [opts]
 */
export function parseRecipe(transcript, opts = {}) {
  counter = 0;
  const text = (transcript || '').trim();
  const result = {
    title: null,
    servings: null,
    prepTime: { minutes: null, estimated: false, basis: null },
    ingredients: [],
    steps: [],
    clarifications: [],
    needsAi: false,
    processor: 'local-heuristic',
    warnings: [],
  };
  if (!text) return result;

  const sentences = splitSentences(text);

  // Non-Latin script: be honest. Keep the spoken sentences as raw steps; do not guess ingredients.
  if (latinRatio(text) < 0.5) {
    result.needsAi = true;
    result.steps = sentences.map((s) => ({ id: nid('s'), text: s, timerSeconds: null, timeText: null, raw: true }));
    result.clarifications.push({
      id: nid('c'),
      type: 'system',
      ref: null,
      question:
        'Automatic ingredient and quantity detection for this language needs Amazon Bedrock, which is not connected yet. ' +
        'Your words are saved exactly as spoken. Use Edit to add the ingredients and quantities yourself.',
      answer: null,
      resolved: false,
    });
    result.warnings.push('non-latin-script');
    return result;
  }

  // Title
  const t = findTitle(sentences);
  if (t) result.title = t.title;

  // Servings
  const sv = text.match(/\bserves\s+(\d+)\b/i) || text.match(/\bfor\s+(\d+)\s+(?:people|persons|members|servings)\b/i);
  if (sv) result.servings = { value: parseInt(sv[1], 10), estimated: false };

  const ingByName = new Map();

  const addIngredient = (name, qty, ctx) => {
    const key = name;
    const existing = ingByName.get(key);
    if (!existing) {
      const ing = {
        id: nid('i'),
        name,
        qtyText: qty ? qty.text : null,
        status: qty ? qty.status : 'missing',
        spoken: qty ? qty.spoken : null,
        accompaniment: !!ctx.accompaniment,
        note: null,
      };
      ingByName.set(key, ing);
      result.ingredients.push(ing);
      return ing;
    }
    if (qty) {
      if (!existing.qtyText) {
        existing.qtyText = qty.text;
        existing.status = qty.status;
        existing.spoken = qty.spoken;
      } else if (existing.qtyText !== qty.text) {
        existing.note = existing.note ? `${existing.note}; also ${qty.text}` : `also ${qty.text} later`;
      }
    }
    if (!ctx.accompaniment) existing.accompaniment = false;
    return existing;
  };

  const titleSentence = t ? t.sentence : null;

  for (const raw of sentences) {
    if (raw === titleSentence && !VERB_RE.test(raw.replace(TITLE_RE, ''))) continue; // intro line
    const clause = raw.replace(LEADERS_RE, '').trim();
    if (!clause) continue;

    const accompaniment = /\bserve\b/i.test(clause);
    const clauseIngredients = [];

    ING_RE.lastIndex = 0;
    let prevEnd = 0;
    let m;
    while ((m = ING_RE.exec(clause)) !== null) {
      const matched = m[1].toLowerCase();
      const name = CANONICAL[matched] || matched;
      const before = clause.slice(prevEnd, m.index);
      const after = clause.slice(m.index + m[0].length);
      let qty = null;

      const size = before.match(SIZE_RE);
      const vagueB = before.match(VAGUE_BEFORE_RE);
      const num = before.match(QTY_RE);
      const toTaste = after.match(TO_TASTE_AFTER_RE);
      const vagueA = after.match(VAGUE_AFTER_RE);

      if (size) {
        qty = { text: size[1].toLowerCase(), status: 'vague', spoken: size[1] };
      } else if (vagueB) {
        qty = { text: vagueB[1].toLowerCase(), status: 'vague', spoken: vagueB[1] };
      } else if (num) {
        const numText = normaliseNumberText(num[1]);
        const unit = tidyUnit(num[2], numText);
        const asSpoken = `${num[1]}${num[2] ? ' ' + num[2] : ''}`;
        // "a"/"an" alone with a unit like pinch/handful reads better as spoken.
        const spokenForm = /^(an?)$/i.test(num[1].trim()) && unit ? `a ${unit}` : null;
        qty = { text: spokenForm || `${numText}${unit ? ' ' + unit : ''}`, status: 'stated', spoken: asSpoken };
      } else if (toTaste) {
        qty = { text: toTaste[1].toLowerCase(), status: 'stated', spoken: toTaste[1] };
      } else if (vagueA) {
        qty = { text: vagueA[1].toLowerCase(), status: 'vague', spoken: vagueA[1] };
      }

      const ing = addIngredient(name, qty, { accompaniment });
      clauseIngredients.push(ing.id);
      prevEnd = m.index + m[0].length;
    }

    const hasVerb = VERB_RE.test(clause);
    if (!hasVerb && !clauseIngredients.length) continue; // chit-chat, not an instruction

    // Stated time, whistles and sensory cues
    const time = detectTime(clause);
    const whistle = clause.match(WHISTLE_RE);
    const cue = CUE_RE.test(clause);
    const vagueTime = clause.match(VAGUE_TIME_RE);

    const step = {
      id: nid('s'),
      text: capitalise(clause).replace(/\s+/g, ' ').replace(/[,;]$/, '') + '.',
      timerSeconds: time ? time.seconds : null,
      timeText: time ? time.text : whistle ? `${whistle[0]}` : null,
      timeIsRange: time ? time.isRange : false,
      raw: false,
    };
    result.steps.push(step);

    if (!time && !whistle && !cue && TIMED_VERB_RE.test(clause)) {
      result.clarifications.push({
        id: nid('c'),
        type: 'timing',
        ref: step.id,
        question: `How long should this step take, or how do you know it's ready? “${step.text}”`,
        answer: null,
        resolved: false,
      });
    } else if (vagueTime) {
      result.clarifications.push({
        id: nid('c'),
        type: 'timing',
        ref: step.id,
        question: `The recording says “${vagueTime[0].replace(/^for\s+/i, '')}”. Roughly how long is that, or what should it look like when done?`,
        answer: null,
        resolved: false,
      });
    }
  }

  // Missing / vague quantities (never filled in by us)
  for (const ing of result.ingredients) {
    if (ing.accompaniment && ing.status === 'missing') continue; // e.g. "serve with rice"
    if (ing.status === 'missing') {
      result.clarifications.push({
        id: nid('c'),
        type: 'quantity',
        ref: ing.id,
        question: `How much ${ing.name} is used? No amount was mentioned.`,
        answer: null,
        resolved: false,
      });
    } else if (ing.status === 'vague') {
      result.clarifications.push({
        id: nid('c'),
        type: 'quantity',
        ref: ing.id,
        question: `For ${ing.name}, the recording says “${ing.spoken}”. Can you give a rough measure, or keep it as spoken?`,
        answer: null,
        resolved: false,
      });
    }
  }

  // Title
  if (!result.title) {
    result.clarifications.unshift({
      id: nid('c'),
      type: 'title',
      ref: null,
      question: 'What is this dish called? The recording does not say.',
      answer: null,
      resolved: false,
    });
  }

  // Total time: only the stated, explicit total — or the sum of stated step times, clearly labelled.
  const total = text.match(/\b(?:takes?|ready in|total(?: time)?(?: is)?|in total)\s+(?:about\s+|around\s+)?(\d+(?:\.\d+)?)\s*(minutes?|mins?|hours?|hrs?)\b/i);
  if (total) {
    result.prepTime = {
      minutes: Math.round(parseFloat(total[1]) * (unitToSeconds(total[2]) / 60)),
      estimated: false,
      basis: 'stated in the recording',
    };
  } else {
    const sum = result.steps.reduce((a, s) => a + (s.timerSeconds || 0), 0);
    if (sum > 0) {
      result.prepTime = {
        minutes: Math.max(1, Math.round(sum / 60)),
        estimated: true,
        basis: 'adds up only the cooking times mentioned in the steps; prep is not included',
      };
    }
  }

  if (!result.steps.length) {
    result.warnings.push('no-steps-detected');
  }
  return result;
}

/** Count of questions still waiting for an answer. */
export function openQuestions(recipe) {
  return (recipe.clarifications || []).filter((c) => !c.resolved).length;
}
