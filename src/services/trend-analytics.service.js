/**
 * Longitudinal analytics over a user's check-ins (computed server-side).
 */
const { decryptJson, parseUtcDate } = require('../crypto-security');

function mean(arr) {
  if (!arr || !arr.length) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function polyfitSlope(y) {
  const n = y.length;
  if (n < 2) return 0.0;
  let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
  for (let i = 0; i < n; i++) {
    sumX += i;
    sumY += y[i];
    sumXY += i * y[i];
    sumX2 += i * i;
  }
  const denom = (n * sumX2 - sumX * sumX);
  if (denom === 0) return 0.0;
  return (n * sumXY - sumX * sumY) / denom;
}

function trend(scores) {
  const recent = scores.slice(-6);
  if (recent.length < 3) {
    return { direction: "not enough data", slope: 0.0, delta: null };
  }
  const slope = polyfitSlope(recent);
  const prev = scores.length >= 6 ? scores.slice(-6, -3) : scores.slice(0, -3);
  const last3 = scores.slice(-3);
  const delta = prev.length ? Math.round((mean(last3) - mean(prev)) * 10) / 10 : null;

  let d;
  if (slope > 2.5) {
    d = "worsening";
  } else if (slope < -2.5) {
    d = "improving";
  } else {
    d = "steady";
  }

  return {
    direction: d,
    slope: Math.round(slope * 100) / 100,
    delta
  };
}

function streakDays(dateStrings) {
  if (!dateStrings || !dateStrings.length) return 0;
  const days = Array.from(new Set(dateStrings.map(d => {
    const dt = parseUtcDate(d);
    if (!dt) return null;
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
  }).filter(Boolean))).sort().reverse();

  if (!days.length) return 0;
  let streak = 1;
  for (let i = 0; i < days.length - 1; i++) {
    const cur = parseUtcDate(days[i]);
    const next = parseUtcDate(days[i + 1]);
    if (!cur || !next) break;
    const diffDays = Math.round((cur - next) / (1000 * 60 * 60 * 24));
    if (diffDays === 1) {
      streak++;
    } else {
      break;
    }
  }
  return streak;
}

function buildDashboard(checkins) {
  if (!checkins || !checkins.length) {
    return { empty: true };
  }
  const scores = checkins.map(c => c.risk_score);
  const tr = trend(scores);
  const emoTotals = {};
  const series = [];

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  for (const c of checkins) {
    const shares = decryptJson(c.emotions_json, {});
    for (const [k, v] of Object.entries(shares)) {
      emoTotals[k] = (emoTotals[k] || 0.0) + v;
    }
    const dt = parseUtcDate(c.created_at) || new Date(c.created_at);
    const dateFormatted = `${String(dt.getUTCDate()).padStart(2, '0')} ${MONTHS[dt.getUTCMonth()]}`;

    series.push({
      id: c.id,
      date: dateFormatted,
      iso: dt.toISOString(),
      risk: c.risk_score,
      level: c.risk_level,
      mood: c.mood,
      sleep: c.sleep_hours,
      stress: c.stress,
      emotions: shares
    });
  }

  const es = Object.values(emoTotals).reduce((a, b) => a + b, 0) || 1.0;
  const emoMix = {};
  const sortedEmos = Object.entries(emoTotals).filter(([_, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  for (const [k, v] of sortedEmos) {
    emoMix[k] = Math.round((100 * v / es) * 10) / 10;
  }

  const moving = [];
  for (let i = 0; i < scores.length; i++) {
    const slice = scores.slice(Math.max(0, i - 2), i + 1);
    moving.push(Math.round(mean(slice) * 10) / 10);
  }
  for (let i = 0; i < series.length; i++) {
    series[i].moving_avg = moving[i];
  }

  const firstAvg = scores.length >= 3 ? mean(scores.slice(0, 3)) : scores[0];
  const lastAvg = scores.length >= 3 ? mean(scores.slice(-3)) : scores[scores.length - 1];

  let progress = null;
  if (scores.length >= 4) {
    const change = Math.round((firstAvg - lastAvg) * 10) / 10;
    let text;
    if (change > 3) {
      text = `Your recent check-ins average ${Math.abs(change)} points lower than when you started.`;
    } else if (change < -3) {
      text = `Your recent check-ins average ${Math.abs(change)} points higher than when you started.`;
    } else {
      text = "Your recent check-ins are about the same as when you started.";
    }
    progress = { change, text };
  }

  const levelCounts = {};
  for (const c of checkins) {
    levelCounts[c.risk_level] = (levelCounts[c.risk_level] || 0) + 1;
  }

  return {
    empty: false,
    count: checkins.length,
    latest: series[series.length - 1],
    trend: tr,
    progress,
    streak: streakDays(checkins.map(c => c.created_at)),
    avg_risk: Math.round(mean(scores) * 10) / 10,
    avg_mood: Math.round(mean(checkins.map(c => c.mood)) * 10) / 10,
    emotion_mix: emoMix,
    level_counts: levelCounts,
    series,
    any_crisis: checkins.some(c => !!c.crisis_flag)
  };
}

module.exports = {
  trend,
  streakDays,
  buildDashboard
};
