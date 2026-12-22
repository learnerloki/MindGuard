/**
 * Encrypted persistence helpers for check-ins and audit logs.
 */
const db = require('../sqlite-database');
const { encryptText, decryptText, decryptJson } = require('../crypto-security');
const pipeline = require('./analysis-pipeline.service');

function audit(event, userId = null, ip = null, detail = null) {
  const stmt = db.prepare(`
    INSERT INTO audit_log (event, user_id, ip, detail)
    VALUES (?, ?, ?, ?)
  `);
  stmt.run(event, userId, ip, (detail || '').substring(0, 200));
}

function userCheckins(userId) {
  const stmt = db.prepare(`
    SELECT * FROM checkins
    WHERE user_id = ?
    ORDER BY created_at ASC, id ASC
  `);
  return stmt.all(userId);
}

function countUserCheckins(userId) {
  return db.prepare('SELECT COUNT(*) as count FROM checkins WHERE user_id = ?').get(userId).count;
}

function userScoreHistory(userId) {
  return db.prepare(`
    SELECT id, created_at, risk_score FROM checkins
    WHERE user_id = ?
    ORDER BY created_at ASC, id ASC
  `).all(userId);
}

function saveCheckin(user, text, mood, stress, sleepHours, createdAt = null) {
  const prior = userScoreHistory(user.id).map(c => c.risk_score);
  const result = pipeline.analyze(text, mood, stress, sleepHours, prior);

  const stmt = db.prepare(`
    INSERT INTO checkins (
      user_id, created_at, text_enc, mood, stress, sleep_hours,
      ml_probability, risk_score, risk_level, crisis_flag,
      dominant_emotion, emotions_json, explanation_json, suggestions_json
    ) VALUES (
      ?, COALESCE(?, datetime('now')), ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?
    )
  `);

  const info = stmt.run(
    user.id,
    createdAt ? (typeof createdAt === 'string' ? createdAt : createdAt.toISOString().replace('T', ' ').substring(0, 19)) : null,
    encryptText(text),
    mood,
    stress !== null && stress !== undefined ? stress : null,
    sleepHours !== null && sleepHours !== undefined ? sleepHours : null,
    result.ml_probability,
    result.risk_score,
    result.risk_level,
    result.crisis ? 1 : 0,
    result.dominant_emotion,
    encryptText(JSON.stringify(result.emotions)),
    encryptText(JSON.stringify(result.explanation)),
    encryptText(JSON.stringify(result.suggestions))
  );

  return db.prepare('SELECT * FROM checkins WHERE id = ?').get(info.lastInsertRowid);
}

function loadCheckin(userId, checkinId) {
  const row = db.prepare('SELECT * FROM checkins WHERE id = ? AND user_id = ?').get(checkinId, userId);
  if (!row) return { row: null, data: null };

  const data = {
    text: decryptText(row.text_enc),
    emotions: decryptJson(row.emotions_json, {}),
    explanation: decryptJson(row.explanation_json, {}),
    suggestions: decryptJson(row.suggestions_json, {})
  };
  return { row, data };
}

module.exports = {
  audit,
  userCheckins,
  countUserCheckins,
  userScoreHistory,
  saveCheckin,
  loadCheckin
};
