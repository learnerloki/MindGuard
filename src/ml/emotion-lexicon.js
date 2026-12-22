/**
 * Transparent emotion, theme, and crisis lexicon rules.
 */
const EMOTIONS = {
  sadness: [
    'sad', 'cry', 'crying', 'tears', 'empty', 'numb', 'down', 'low', 'miserable',
    'heartbroken', 'grief', 'unhappy', 'depressed', 'gloomy', 'grey', 'heavy'
  ],
  anxiety: [
    'anxious', 'anxiety', 'worried', 'worry', 'nervous', 'panic', 'scared', 'afraid',
    'restless', 'overthinking', 'tense', 'dread', 'uneasy', 'overwhelmed', 'stressed',
    'stress', 'pressure'
  ],
  anger: [
    'angry', 'furious', 'annoyed', 'irritated', 'frustrated', 'hate', 'rage', 'mad',
    'resent', 'fed up'
  ],
  loneliness: [
    'alone', 'lonely', 'isolated', 'isolating', 'invisible', 'unwanted', 'ignored',
    'left out', 'nobody', 'no one', 'homesick'
  ],
  hopelessness: [
    'hopeless', 'pointless', 'worthless', 'useless', 'failure', 'burden',
    'give up', 'no point', 'never get better', 'no future', 'trapped', 'broken'
  ],
  fatigue: [
    'tired', 'exhausted', 'drained', 'sleepy', 'fatigue', 'burnt out', 'burnout',
    'no energy', "can't sleep", 'cannot sleep', 'insomnia', 'wiped'
  ],
  joy: [
    'happy', 'glad', 'excited', 'grateful', 'proud', 'fun', 'enjoy', 'enjoyed', 'great',
    'good', 'love', 'loved', 'celebrate', 'cheerful', 'thrilled', 'relieved'
  ],
  calm: [
    'calm', 'relaxed', 'peaceful', 'rested', 'content', 'okay', 'fine', 'better',
    'hopeful', 'optimistic', 'steady'
  ]
};

const NEGATIVE = new Set(['sadness', 'anxiety', 'anger', 'loneliness', 'hopelessness', 'fatigue']);
const POSITIVE = new Set(['joy', 'calm']);
const NEGATORS = new Set(['not', 'no', 'never', "n't", 'hardly', 'barely', 'without']);

const SINGLE_WORDS = {};
const MULTI_PHRASES = [];
for (const emo in EMOTIONS) {
  for (const w of EMOTIONS[emo]) {
    if (w.includes(' ')) {
      MULTI_PHRASES.push({ emo, words: w.split(' ') });
    } else {
      if (!SINGLE_WORDS[w]) SINGLE_WORDS[w] = [];
      SINGLE_WORDS[w].push(emo);
    }
  }
}
MULTI_PHRASES.sort((a, b) => b.words.length - a.words.length);

function applyEmotionHit(hits, emo, toks, startIdx) {
  const window = toks.slice(Math.max(0, startIdx - 2), startIdx);
  const negated = window.some(w => NEGATORS.has(w) || w.endsWith("n't"));
  if (negated && POSITIVE.has(emo)) {
    hits.sadness += 0.5;
  } else if (!(negated && NEGATIVE.has(emo))) {
    hits[emo] += 1.0;
  }
}

function norm(text) {
  return (text || '').toLowerCase().replace(/’/g, "'");
}

function emotionProfile(text) {
  const t = norm(text);
  const toks = t.match(/[a-z']+/g) || [];
  const hits = {};
  for (const e in EMOTIONS) hits[e] = 0.0;

  const consumed = new Set();

  // Multi-word phrases matched strictly on token boundaries (longest first)
  for (let i = 0; i < toks.length; i++) {
    if (consumed.has(i)) continue;
    for (const { emo, words } of MULTI_PHRASES) {
      if (i + words.length > toks.length) continue;
      let match = true;
      for (let j = 0; j < words.length; j++) {
        if (consumed.has(i + j) || toks[i + j] !== words[j]) {
          match = false;
          break;
        }
      }
      if (match) {
        applyEmotionHit(hits, emo, toks, i);
        for (let j = 0; j < words.length; j++) consumed.add(i + j);
        break;
      }
    }
  }

  // Single-word tokens outside consumed multi-word spans
  for (let i = 0; i < toks.length; i++) {
    if (consumed.has(i)) continue;
    const emos = SINGLE_WORDS[toks[i]];
    if (!emos) continue;
    for (const emo of emos) {
      applyEmotionHit(hits, emo, toks, i);
    }
  }

  const s = Object.values(hits).reduce((a, b) => a + b, 0);
  const shares = {};
  for (const e in hits) {
    shares[e] = s > 0 ? Math.round((hits[e] / s) * 1000) / 1000 : 0.0;
  }

  const neg = Array.from(NEGATIVE).reduce((acc, e) => acc + hits[e], 0);
  const pos = Array.from(POSITIVE).reduce((acc, e) => acc + hits[e], 0);

  let burden = 0.0;
  if (s > 0) {
    burden = (neg / s) * Math.min(1.0, s / 3.0);
  }

  let dominant = 'neutral';
  let maxHit = 0;
  for (const e in hits) {
    if (hits[e] > maxHit) {
      maxHit = hits[e];
      dominant = e;
    }
  }

  return {
    shares,
    dominant,
    burden: Math.round(burden * 1000) / 1000,
    negative_hits: neg,
    positive_hits: pos
  };
}

const THEMES = {
  'academic pressure': [
    'exam', 'exams', 'grade', 'grades', 'marks', 'assignment', 'backlog',
    'deadline', 'deadlines', 'study', 'studies', 'placement', 'placements',
    'semester', 'viva', 'cgpa', 'lab', 'project', 'class', 'classes'
  ],
  sleep: ['sleep', 'slept', 'insomnia', 'awake', 'nap', 'bed', 'tired', 'exhausted'],
  'social connection': [
    'friend', 'friends', 'roommate', 'roommates', 'alone', 'lonely',
    'isolated', 'party', 'club', 'hostel', 'classmates'
  ],
  family: ['parents', 'mom', 'dad', 'mother', 'father', 'family', 'sister', 'brother', 'home'],
  relationships: ['girlfriend', 'boyfriend', 'breakup', 'partner', 'crush', 'relationship'],
  money: ['money', 'fees', 'loan', 'rent', 'financial', 'afford', 'debt', 'scholarship'],
  'physical health': ['headache', 'sick', 'ill', 'pain', 'appetite', 'eating', 'fever', 'health'],
  'future worries': ['future', 'career', 'job', 'jobs', 'internship', 'placement', 'placements', 'expectations', 'disappoint']
};

function detectThemes(text, maxThemes = 4) {
  const words = new Set((norm(text).match(/[a-z']+/g) || []));
  const scored = [];
  for (const theme in THEMES) {
    let count = 0;
    for (const w of THEMES[theme]) {
      if (words.has(w)) count++;
    }
    if (count > 0) scored.push([count, theme]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  return scored.slice(0, maxThemes).map(item => item[1]);
}

const CRISIS_PATTERNS = [
  /\bkill (my ?self|myself)\b/i,
  /\bsuicid(e|al)\b/i,
  /\bend (my|this) life\b/i,
  /\bend it all\b/i,
  /\bwant(ed)? to die\b/i,
  /\bwish i (was|were) dead\b/i,
  /\bbetter off (dead|without me)\b/i,
  /\bno reason to (live|go on)\b/i,
  /\bdon'?t want to (live|be here|exist)\b/i,
  /\b(hurt|harm|cut) (my ?self|myself)\b/i,
  /\bself[- ]?harm\b/i,
  /\btake my (own )?life\b/i,
  /\bcan'?t go on\b/i
];

function crisisSignal(text) {
  const t = norm(text);
  return CRISIS_PATTERNS.some(pat => pat.test(t));
}

module.exports = {
  EMOTIONS,
  THEMES,
  emotionProfile,
  detectThemes,
  crisisSignal
};
