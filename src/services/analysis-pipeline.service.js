/**
 * End-to-end analysis of one check-in.
 */
const classifier = require('../ml/text-risk-classifier');
const lexicon = require('../ml/emotion-lexicon');
const analytics = require('./trend-analytics.service');
const recommender = require('./coping-recommender.service');
const risk = require('./risk-fusion.service');

let modelInstance = null;

function getModel() {
  if (!modelInstance) {
    modelInstance = classifier.loadOrTrain();
  }
  return modelInstance;
}

function analyze(text, mood, stress, sleepHours, priorScores = []) {
  const model = getModel();
  const p = model.predictProba(text);
  const explanation = model.explain(text);
  const emo = lexicon.emotionProfile(text);
  const themes = lexicon.detectThemes(text);
  const crisis = lexicon.crisisSignal(text);
  const r = risk.fuse(p, mood, stress, sleepHours, emo.burden, crisis);

  const activities = recommender.pickActivities(
    emo.dominant,
    emo.shares,
    themes,
    stress,
    sleepHours
  );

  const trendInfo = analytics.trend([...priorScores, r.score]);
  const steps = recommender.nextSteps(r.level, crisis, trendInfo, themes);

  explanation.themes = themes;
  explanation.risk_components = r.components;

  return {
    ml_probability: Math.round(p * 10000) / 10000,
    risk_score: r.score,
    risk_level: r.level,
    crisis,
    dominant_emotion: emo.dominant,
    emotions: emo.shares,
    explanation,
    suggestions: {
      activities,
      next_steps: steps
    }
  };
}

module.exports = {
  getModel,
  analyze
};
