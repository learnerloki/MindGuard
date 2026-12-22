/**
 * Pure JavaScript Text Risk Classifier with exact, per-term explanations.
 * Pipeline: clean_text -> TF-IDF (1-2 grams) -> Logistic Regression.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../app-config');
const dataset = require('./training-dataset');

const URL_RE = /https?:\/\/\S+|www\.\S+/g;
const REPEAT_RE = /(.)\1{2,}/g;
const WORD_RE = /[a-z']+/i;

const KEEP_WORDS = new Set([
  "not", "no", "never", "nothing", "nobody", "cannot", "can't", "don't", "won't",
  "empty", "cry", "alone", "down"
]);
const ENGLISH_STOP_WORDS = new Set([
  "a", "about", "above", "across", "after", "afterwards", "again", "against", "all",
  "almost", "alone", "along", "already", "also", "although", "always", "am", "among",
  "amongst", "amoungst", "amount", "an", "and", "another", "any", "anyhow", "anyone",
  "anything", "anyway", "anywhere", "are", "around", "as", "at", "back", "be", "became",
  "because", "become", "becomes", "becoming", "been", "before", "beforehand", "behind",
  "being", "below", "beside", "besides", "between", "beyond", "bill", "both", "bottom",
  "but", "by", "call", "can", "cannot", "cant", "co", "con", "could", "couldnt", "cry",
  "de", "describe", "detail", "do", "done", "down", "due", "during", "each", "eg", "eight",
  "either", "eleven", "else", "elsewhere", "empty", "enough", "etc", "even", "ever",
  "every", "everyone", "everything", "everywhere", "except", "few", "fifteen", "fifty",
  "fill", "find", "fire", "first", "five", "for", "former", "formerly", "forty", "found",
  "four", "from", "front", "full", "further", "get", "give", "go", "had", "has", "hasnt",
  "have", "he", "hence", "her", "here", "hereafter", "hereby", "herein", "hereupon", "hers",
  "herself", "him", "himself", "his", "how", "however", "hundred", "i", "ie", "if", "in",
  "inc", "indeed", "interest", "into", "is", "it", "its", "itself", "keep", "last", "latter",
  "latterly", "least", "less", "ltd", "made", "many", "may", "me", "meanwhile", "might",
  "mill", "mine", "more", "moreover", "most", "mostly", "move", "much", "must", "my",
  "myself", "name", "namely", "neither", "never", "nevertheless", "next", "nine", "no",
  "nobody", "none", "noone", "nor", "not", "nothing", "now", "nowhere", "of", "off", "often",
  "on", "once", "one", "only", "onto", "or", "other", "others", "otherwise", "our", "ours",
  "ourselves", "out", "over", "own", "part", "per", "perhaps", "please", "put", "rather", "re",
  "same", "see", "seem", "seemed", "seeming", "seems", "serious", "several", "she", "should",
  "show", "side", "since", "sincere", "six", "sixty", "so", "some", "somehow", "someone",
  "something", "sometime", "sometimes", "somewhere", "still", "such", "system", "take", "ten",
  "than", "that", "the", "their", "them", "themselves", "then", "thence", "there", "thereafter",
  "thereby", "therefore", "therein", "thereupon", "these", "they", "thick", "thin", "third",
  "this", "those", "though", "three", "through", "throughout", "thru", "thus", "to", "together",
  "too", "top", "toward", "towards", "twelve", "twenty", "two", "un", "under", "until", "up",
  "upon", "us", "very", "via", "was", "we", "well", "were", "what", "whatever", "when", "whence",
  "whenever", "where", "whereafter", "whereas", "whereby", "wherein", "whereupon", "wherever",
  "whether", "which", "while", "whither", "who", "whoever", "whole", "whom", "whose", "why",
  "will", "with", "within", "without", "would", "yet", "you", "your", "yours", "yourself",
  "yourselves"
]);

const DISPLAY_STOP = new Set(
  [...ENGLISH_STOP_WORDS].filter(x => !KEEP_WORDS.has(x)).concat(["i'm", "i've", "it's", "i'll", "im"])
);

const GENERIC = new Set(["feel", "feeling", "like", "day", "just", "really", "much", "get", "got", "going"]);

function cleanText(text) {
  let t = (text || '').toLowerCase().replace(/’/g, "'");
  t = t.replace(URL_RE, " ");
  t = t.replace(REPEAT_RE, "$1$1");
  return t;
}

class TextRiskModel {
  constructor(vocab, idf, coef, intercept, metrics, meta) {
    this.vocab = vocab;       // term -> index
    this.idf = idf;           // index -> idf float
    this.coef = coef;         // index -> weight float
    this.intercept = intercept;
    this.metrics = metrics || {};
    this.meta = meta || {};
    
    // Reverse map: index -> term
    this.names = [];
    for (const term in vocab) {
      this.names[vocab[term]] = term;
    }
  }

  transform(text) {
    const counts = countVocabNgrams(tokenizeText(text), this.vocab);

    const vector = {};
    let normSq = 0;
    for (const term in counts) {
      const idx = this.vocab[term];
      // sublinear tf: 1 + ln(tf)
      const tf = 1 + Math.log(counts[term]);
      const val = tf * this.idf[idx];
      vector[idx] = val;
      normSq += val * val;
    }

    // L2 norm
    const l2Norm = Math.sqrt(normSq) || 1.0;
    for (const idx in vector) {
      vector[idx] /= l2Norm;
    }
    return vector;
  }

  predictProba(text) {
    const x = this.transform(text);
    if (Object.keys(x).length === 0) return 0.5;
    let logit = this.intercept;
    for (const idx in x) {
      logit += (this.coef[idx] || 0) * x[idx];
    }
    return 1 / (1 + Math.exp(-logit));
  }

  explain(text, topK = 6) {
    const x = this.transform(text);
    const contribs = {};
    for (const idx in x) {
      const term = this.names[idx];
      contribs[term] = (this.coef[idx] || 0) * x[idx];
    }

    const keep = (term) => {
      const parts = term.split(' ');
      return !parts.some(p => DISPLAY_STOP.has(p) || GENERIC.has(p));
    };

    const shown = {};
    for (const t in contribs) {
      if (keep(t)) shown[t] = contribs[t];
    }

    const pick = (items) => {
      let chosen = [];
      for (const [t, c] of items) {
        if (chosen.some(([u]) => u.includes(' ') && u.split(' ').includes(t))) {
          continue;
        }
        chosen = chosen.filter(([u]) => !(t.includes(' ') && t.split(' ').includes(u)));
        chosen.push([t, c]);
        if (chosen.length >= topK) break;
      }
      return chosen;
    };

    const posEntries = Object.entries(shown).filter(([_, c]) => c > 0).sort((a, b) => b[1] - a[1]);
    const negEntries = Object.entries(shown).filter(([_, c]) => c < 0).sort((a, b) => a[1] - b[1]);

    const pos = pick(posEntries);
    const neg = pick(negEntries);

    const total = Object.values(shown).reduce((acc, c) => acc + Math.abs(c), 0) || 1.0;
    const normList = (lst) => lst.map(([t, c]) => ({
      term: t,
      weight: Math.round(c * 10000) / 10000,
      share: Math.round((100 * Math.abs(c) / total) * 10) / 10
    }));

    return {
      baseline_logit: Math.round(this.intercept * 1000) / 1000,
      raises_risk: normList(pos),
      lowers_risk: normList(neg),
      tokens: this._tokenLevels(text, contribs),
      n_features_used: Object.keys(contribs).length
    };
  }

  _tokenLevels(text, contribs) {
    const pieces = (text || '').match(/[a-z'’]+|[^a-z'’\s]+|\s+/gi) || [];
    const wordIdx = [];
    const normWords = [];
    for (let i = 0; i < pieces.length; i++) {
      const p = cleanText(pieces[i]).trim();
      if (WORD_RE.test(p)) {
        wordIdx.push(i);
        normWords.push(p);
      }
    }

    const score = new Array(pieces.length).fill(0.0);
    const dull = (w) => DISPLAY_STOP.has(w) || GENERIC.has(w);

    for (let k = 0; k < wordIdx.length; k++) {
      const i = wordIdx[k];
      const w = normWords[k];
      if (w in contribs && !dull(w)) {
        score[i] += contribs[w];
      }
      if (k + 1 < wordIdx.length) {
        const w2 = normWords[k + 1];
        const bg = `${w} ${w2}`;
        if (bg in contribs) {
          const live = [
            !dull(w) ? i : null,
            !dull(w2) ? wordIdx[k + 1] : null
          ].filter(x => x !== null);
          for (const j of live) {
            score[j] += contribs[bg] / live.length;
          }
        }
      }
    }

    let mx = 0.0;
    for (let s of score) {
      if (Math.abs(s) > mx) mx = Math.abs(s);
    }
    if (mx === 0.0) mx = 1.0;

    const out = [];
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      const s = score[i];
      let lvl = 0;
      if (Math.abs(s) >= 0.12 * mx) {
        lvl = 1 + (Math.abs(s) / mx > 0.4 ? 1 : 0) + (Math.abs(s) / mx > 0.75 ? 1 : 0);
      }
      out.push({ t: p, level: lvl, dir: s > 0 ? 'risk' : 'protect' });
    }
    return out;
  }
}

function clampLogit(val) {
  return Math.max(-50, Math.min(50, val));
}

function sigPathFor(modelPath) {
  return path.join(
    path.dirname(modelPath),
    path.basename(modelPath, path.extname(modelPath)) + '.sig'
  );
}

function signText(rawJson) {
  return crypto.createHmac('sha256', String(config.SECRET_KEY))
    .update('mindguard-model-v1:' + rawJson, 'utf8')
    .digest('hex');
}

function verifyModelSignature(modelPath = config.MODEL_PATH) {
  try {
    const sp = sigPathFor(modelPath);
    if (!fs.existsSync(modelPath) || !fs.existsSync(sp)) return false;
    const raw = fs.readFileSync(modelPath, 'utf8');
    const actualSig = fs.readFileSync(sp, 'utf8').trim();
    const expectedSig = signText(raw);
    if (!actualSig || actualSig.length !== expectedSig.length) return false;
    return crypto.timingSafeEqual(Buffer.from(actualSig, 'utf8'), Buffer.from(expectedSig, 'utf8'));
  } catch (e) {
    return false;
  }
}

function makeRng(seed = 42) {
  let s = seed >>> 0;
  return function nextFloat() {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function shuffleArray(items, rng) {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

function tokenizeText(text) {
  return cleanText(text).match(/[a-z']+/g) || [];
}

function countVocabNgrams(tokens, vocab) {
  const counts = {};
  for (let i = 0; i < tokens.length; i++) {
    const t1 = tokens[i];
    if (t1 in vocab) counts[t1] = (counts[t1] || 0) + 1;
    if (i + 1 < tokens.length) {
      const t2 = `${t1} ${tokens[i + 1]}`;
      if (t2 in vocab) counts[t2] = (counts[t2] || 0) + 1;
    }
  }
  return counts;
}

function fitLogisticCore(texts, labels, metrics = {}, meta = {}, seed = 42) {
  const df = {};
  const docTokens = [];
  for (const text of texts) {
    const toks = tokenizeText(text);
    docTokens.push(toks);
    const seen = new Set();
    for (let i = 0; i < toks.length; i++) {
      seen.add(toks[i]);
      if (i + 1 < toks.length) seen.add(`${toks[i]} ${toks[i + 1]}`);
    }
    for (const term of seen) df[term] = (df[term] || 0) + 1;
  }

  let minDf = texts.length >= 10 ? 2 : 1;
  let vocab = {};
  let idx = 0;
  for (const term in df) {
    if (df[term] >= minDf) vocab[term] = idx++;
  }
  if (idx === 0 && minDf > 1) {
    for (const term in df) vocab[term] = idx++;
  }

  const n = texts.length;
  const idf = new Array(idx);
  for (const term in vocab) {
    idf[vocab[term]] = Math.log((1 + n) / (1 + df[term])) + 1;
  }

  const docVecs = new Array(n);
  for (let i = 0; i < n; i++) {
    const counts = countVocabNgrams(docTokens[i], vocab);
    let normSq = 0;
    const vec = {};
    for (const t in counts) {
      const tIdx = vocab[t];
      const val = (1 + Math.log(counts[t])) * idf[tIdx];
      vec[tIdx] = val;
      normSq += val * val;
    }
    const l2 = Math.sqrt(normSq) || 1.0;
    for (const tIdx in vec) vec[tIdx] /= l2;
    docVecs[i] = vec;
  }

  const weights = new Array(idx).fill(0.0);
  let bias = 0.0;
  const epochs = 35;
  const lr = 0.5;
  const reg = 0.0001;
  const rng = makeRng(seed);
  const baseOrder = Array.from({ length: n }, (_, k) => k);

  for (let ep = 0; ep < epochs; ep++) {
    const curLr = lr / (1 + 0.05 * ep);
    const order = shuffleArray(baseOrder, rng);
    for (const i of order) {
      const x = docVecs[i];
      let dot = bias;
      for (const tIdx in x) dot += weights[tIdx] * x[tIdx];
      const prob = 1 / (1 + Math.exp(-clampLogit(dot)));
      const err = prob - labels[i];

      bias -= curLr * err;
      for (const tIdx in x) {
        weights[tIdx] -= curLr * (err * x[tIdx] + reg * weights[tIdx]);
      }
    }
  }

  return new TextRiskModel(vocab, idf, weights, bias, metrics, meta);
}

function evaluateMultinomialNB(trainTexts, trainLabels, testTexts, vocab) {
  const V = Math.max(1, Object.keys(vocab).length);
  const posCounts = new Array(V).fill(0);
  const negCounts = new Array(V).fill(0);
  let posWords = 0, negWords = 0, posDocs = 0, negDocs = 0;

  for (let i = 0; i < trainTexts.length; i++) {
    const counts = countVocabNgrams(tokenizeText(trainTexts[i]), vocab);
    const isPos = trainLabels[i] === 1;
    if (isPos) posDocs++;
    else negDocs++;
    for (const t in counts) {
      const idx = vocab[t];
      const c = counts[t];
      if (isPos) { posCounts[idx] += c; posWords += c; }
      else { negCounts[idx] += c; negWords += c; }
    }
  }

  const logPriorPos = Math.log((posDocs + 0.5) / (trainTexts.length + 1));
  const logPriorNeg = Math.log((negDocs + 0.5) / (trainTexts.length + 1));
  const logPos = posCounts.map(c => Math.log((c + 1) / (posWords + V)));
  const logNeg = negCounts.map(c => Math.log((c + 1) / (negWords + V)));

  return testTexts.map(txt => {
    const counts = countVocabNgrams(tokenizeText(txt), vocab);
    let lp = logPriorPos, ln = logPriorNeg;
    for (const t in counts) {
      const idx = vocab[t];
      const c = counts[t];
      lp += c * logPos[idx];
      ln += c * logNeg[idx];
    }
    return 1 / (1 + Math.exp(-clampLogit(lp - ln)));
  });
}

function computeMetrics(yTrue, yProbs) {
  let tp = 0, fp = 0, tn = 0, fn = 0;
  let nPos = 0, nNeg = 0;
  const paired = new Array(yTrue.length);
  for (let i = 0; i < yTrue.length; i++) {
    const y = yTrue[i] === 1 ? 1 : 0;
    const p = yProbs[i];
    paired[i] = [p, y];
    const pred = p >= 0.5 ? 1 : 0;
    if (y === 1) {
      nPos++;
      if (pred === 1) tp++;
      else fn++;
    } else {
      nNeg++;
      if (pred === 1) fp++;
      else tn++;
    }
  }

  const total = Math.max(1, yTrue.length);
  const accuracy = (tp + tn) / total;
  const precision = (tp + fp) > 0 ? tp / (tp + fp) : 0;
  const recall = (tp + fn) > 0 ? tp / (tp + fn) : 0;
  const f1 = (precision + recall) > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  let auc = 0.5;
  if (nPos > 0 && nNeg > 0) {
    paired.sort((a, b) => a[0] - b[0]);
    let posRankSum = 0;
    let i = 0;
    while (i < paired.length) {
      let j = i + 1;
      while (j < paired.length && paired[j][0] === paired[i][0]) j++;
      const avgRank = (i + 1 + j) / 2;
      for (let k = i; k < j; k++) {
        if (paired[k][1] === 1) posRankSum += avgRank;
      }
      i = j;
    }
    auc = (posRankSum - (nPos * (nPos + 1)) / 2) / (nPos * nNeg);
  }

  const r3 = (v) => Math.round(v * 1000) / 1000;
  return {
    accuracy: r3(accuracy),
    precision: r3(precision),
    recall: r3(recall),
    f1: r3(f1),
    auc: r3(auc)
  };
}

function buildGroupEntries(labels, groups) {
  const byGroup = new Map();
  for (let i = 0; i < labels.length; i++) {
    const g = groups ? groups[i] : i;
    if (!byGroup.has(g)) byGroup.set(g, { label: labels[i], indices: [] });
    byGroup.get(g).indices.push(i);
  }
  const pos = [], neg = [];
  for (const entry of byGroup.values()) {
    if (entry.label === 1) pos.push(entry.indices);
    else neg.push(entry.indices);
  }
  return { pos, neg };
}

function stratifiedSplit(labels, testFrac = 0.2, seed = 42, groups = null) {
  const rng = makeRng(seed);
  const { pos, neg } = buildGroupEntries(labels, groups);
  const sp = shuffleArray(pos, rng);
  const sn = shuffleArray(neg, rng);
  const nTestPos = sp.length >= 2 ? Math.max(1, Math.round(sp.length * testFrac)) : 0;
  const nTestNeg = sn.length >= 2 ? Math.max(1, Math.round(sn.length * testFrac)) : 0;
  const testIdx = [...sp.slice(0, nTestPos).flat(), ...sn.slice(0, nTestNeg).flat()];
  const trainIdx = [...sp.slice(nTestPos).flat(), ...sn.slice(nTestNeg).flat()];
  return { trainIdx, testIdx };
}

function stratifiedKFolds(labels, k = 5, seed = 42, groups = null) {
  const rng = makeRng(seed);
  const { pos, neg } = buildGroupEntries(labels, groups);
  const folds = Array.from({ length: k }, () => []);
  shuffleArray(pos, rng).forEach((idxs, i) => folds[i % k].push(...idxs));
  shuffleArray(neg, rng).forEach((idxs, i) => folds[i % k].push(...idxs));
  return folds.filter(f => f.length > 0);
}

function train(save = true) {
  let texts, labels, groups, source, isSeed;
  if (config.CUSTOM_DATASET && fs.existsSync(config.CUSTOM_DATASET)) {
    const res = dataset.loadCsv(config.CUSTOM_DATASET);
    texts = res.texts;
    labels = res.labels;
    groups = res.groups;
    source = `custom CSV (${texts.length} rows)`;
    isSeed = false;
  } else {
    const res = dataset.buildSeedCorpus();
    texts = res.texts;
    labels = res.labels;
    groups = res.groups;
    source = `built-in seed corpus (${texts.length} synthetic posts)`;
    isSeed = true;
  }

  const hasPos = labels.some(l => l === 1);
  const hasNeg = labels.some(l => l === 0);
  if (texts.length < 2 || !hasPos || !hasNeg) {
    throw new Error(`Training dataset invalid: requires at least 2 valid rows with both classes 0 and 1 (got ${texts.length} rows).`);
  }

  // 1. Honest group-stratified 80/20 holdout + Multinomial Naive Bayes baseline
  const { trainIdx, testIdx } = stratifiedSplit(labels, 0.2, 42, groups);
  const trTexts = trainIdx.map(i => texts[i]);
  const trLabels = trainIdx.map(i => labels[i]);
  const teTexts = testIdx.map(i => texts[i]);
  const teLabels = testIdx.map(i => labels[i]);

  const holdoutModel = fitLogisticCore(trTexts, trLabels, {}, {}, 42);
  const holdoutProbs = teTexts.map(t => holdoutModel.predictProba(t));
  const holdout = computeMetrics(teLabels, holdoutProbs);
  const nbProbs = evaluateMultinomialNB(trTexts, trLabels, teTexts, holdoutModel.vocab);
  const nbMetrics = computeMetrics(teLabels, nbProbs);

  // 2. Group-stratified 5-fold cross-validation F1
  const folds = stratifiedKFolds(labels, 5, 42, groups);
  const cvF1s = [];
  for (let f = 0; f < folds.length; f++) {
    const valSet = new Set(folds[f]);
    const fTrT = [], fTrL = [], fVaT = [], fVaL = [];
    for (let i = 0; i < texts.length; i++) {
      if (valSet.has(i)) { fVaT.push(texts[i]); fVaL.push(labels[i]); }
      else { fTrT.push(texts[i]); fTrL.push(labels[i]); }
    }
    if (!fVaT.length || !fTrT.length) continue;
    const fm = fitLogisticCore(fTrT, fTrL, {}, {}, 100 + f);
    const fProbs = fVaT.map(t => fm.predictProba(t));
    cvF1s.push(computeMetrics(fVaL, fProbs).f1);
  }
  const cvMean = cvF1s.length ? cvF1s.reduce((a, b) => a + b, 0) / cvF1s.length : holdout.f1;
  const cvVar = cvF1s.length ? cvF1s.reduce((a, b) => a + Math.pow(b - cvMean, 2), 0) / cvF1s.length : 0;

  const metrics = {
    holdout,
    comparison: {
      "Logistic Regression (deployed)": holdout,
      "Multinomial Naive Bayes": nbMetrics
    },
    cv_f1_mean: Math.round(cvMean * 1000) / 1000,
    cv_f1_std: Math.round(Math.sqrt(cvVar) * 1000) / 1000
  };

  // 3. Fit final production model on 100% of corpus
  const fullModel = fitLogisticCore(texts, labels, metrics, {}, 42);
  fullModel.meta = {
    data_source: source,
    is_seed_data: isSeed,
    n_train: trainIdx.length,
    n_test: testIdx.length,
    trained_at: new Date().toISOString().replace('T', ' ').substring(0, 16),
    features: Object.keys(fullModel.vocab).length
  };

  if (save) {
    const payload = JSON.stringify({
      vocab: fullModel.vocab,
      idf: fullModel.idf,
      coef: fullModel.coef,
      intercept: fullModel.intercept,
      metrics: fullModel.metrics,
      meta: fullModel.meta
    });
    fs.writeFileSync(config.MODEL_PATH, payload, 'utf8');
    fs.writeFileSync(sigPathFor(config.MODEL_PATH), signText(payload) + '\n', 'utf8');
  }
  return fullModel;
}

function loadOrTrain() {
  if (fs.existsSync(config.MODEL_PATH)) {
    if (verifyModelSignature(config.MODEL_PATH)) {
      try {
        const blob = JSON.parse(fs.readFileSync(config.MODEL_PATH, 'utf8'));
        return new TextRiskModel(blob.vocab, blob.idf, blob.coef, blob.intercept, blob.metrics, blob.meta);
      } catch (e) {
        console.warn('[MindGuard] Model JSON invalid; retraining model.', e.message);
      }
    } else {
      console.warn('[MindGuard] Model signature missing or invalid; retraining model.');
    }
  }
  return train(true);
}

module.exports = {
  cleanText,
  TextRiskModel,
  train,
  loadOrTrain,
  verifyModelSignature
};
