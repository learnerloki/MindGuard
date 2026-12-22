/**
 * Fuses the text model with self-reported signals into one screening score.
 */
const WEIGHTS = { text: 0.60, mood: 0.15, stress: 0.08, sleep: 0.05, emotion: 0.12 };
const LEVELS = [[30, 'low'], [55, 'moderate'], [75, 'elevated'], [101, 'high']];
const LEVEL_LABEL = { low: 'Low', moderate: 'Moderate', elevated: 'Elevated', high: 'High' };

function sleepPenalty(hours) {
  if (hours === null || hours === undefined || isNaN(hours)) return null;
  if (hours < 7) return Math.min(1.0, (7 - hours) / 4);
  if (hours > 9) return Math.min(1.0, (hours - 9) / 4);
  return 0.0;
}

function levelFor(score) {
  for (const [cap, name] of LEVELS) {
    if (score < cap) return name;
  }
  return 'high';
}

function clamp01(v) {
  return Math.max(0.0, Math.min(1.0, v));
}

function fuse(pText, mood, stress, sleepHours, emotionBurden, crisis) {
  const parts = {
    text: Number.isFinite(pText) ? clamp01(pText) : null,
    mood: Number.isFinite(mood) ? clamp01((5 - mood) / 4) : null,
    stress: (stress !== null && stress !== undefined && Number.isFinite(stress))
      ? clamp01((stress - 1) / 4)
      : null,
    sleep: sleepPenalty(sleepHours),
    emotion: Number.isFinite(emotionBurden) ? clamp01(emotionBurden) : null
  };

  const used = {};
  for (const k in parts) {
    if (parts[k] !== null && parts[k] !== undefined && Number.isFinite(parts[k])) {
      used[k] = parts[k];
    }
  }

  let wsum = 0;
  for (const k in used) wsum += WEIGHTS[k];

  let score = 0.0;
  const contrib = {};
  if (wsum > 0) {
    let dot = 0;
    for (const k in used) dot += WEIGHTS[k] * used[k];
    score = 100 * dot / wsum;
    for (const k in used) {
      contrib[k] = Math.round((100 * WEIGHTS[k] * used[k] / wsum) * 10) / 10;
    }
  }

  if (crisis) {
    score = Math.max(score, 88.0);
  }
  score = Math.round(Math.max(0.0, Math.min(100.0, score)) * 10) / 10;

  return {
    score,
    level: crisis ? 'high' : levelFor(score),
    components: contrib,
    crisis
  };
}

module.exports = {
  WEIGHTS,
  LEVELS,
  LEVEL_LABEL,
  sleepPenalty,
  levelFor,
  fuse
};
