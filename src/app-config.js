/**
 * Central configuration for MindGuard (Node.js).
 */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const BASE_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(BASE_DIR, 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function persistedSecret(name, envVar, nbytes = 32) {
  if (process.env[envVar]) {
    return Buffer.from(process.env[envVar]);
  }
  const secretPath = path.join(DATA_DIR, name);
  if (!fs.existsSync(secretPath)) {
    const b64 = crypto.randomBytes(nbytes).toString('base64url');
    fs.writeFileSync(secretPath, b64);
    try { fs.chmodSync(secretPath, 0o600); } catch (e) {}
  }
  return fs.readFileSync(secretPath).toString('utf8').trim();
}

module.exports = {
  APP_NAME: 'MindGuard',
  APP_TAGLINE: 'Private, explainable mental-health check-ins for students',

  BASE_DIR,
  DATA_DIR,
  DB_PATH: process.env.MINDGUARD_DB || path.join(DATA_DIR, 'mindguard.db'),
  MODEL_PATH: path.join(DATA_DIR, 'risk_model.json'),
  CUSTOM_DATASET: process.env.MINDGUARD_DATASET || '',

  SESSION_COOKIE: 'mg_session',
  SESSION_MAX_AGE: 1000 * 60 * 60 * 2, // 2 hours
  LOGIN_MAX_ATTEMPTS: 5,
  LOGIN_LOCK_MINUTES: 15,
  PASSWORD_MIN_LENGTH: 10,
  RATE_LIMIT_PER_MIN: 30,

  MIN_TEXT_CHARS: 15,
  MAX_TEXT_CHARS: 3000,

  SECRET_KEY: String(persistedSecret('.secret_key', 'MINDGUARD_SECRET_KEY')),
  FIELD_ENCRYPTION_KEY: String(persistedSecret('.field_key', 'MINDGUARD_FIELD_KEY')),

  COOKIE_SECURE: process.env.MINDGUARD_COOKIE_SECURE === '1',

  CRISIS_RESOURCES: [
    { name: 'Tele-MANAS (India, 24x7, free)', contact: '14416 or 1-800-891-4416' },
    { name: 'KIRAN Mental Health Helpline (India)', contact: '1800-599-0019' },
    { name: 'Emergency services (India)', contact: '112' },
    { name: 'Outside India', contact: 'findahelpline.com lists local helplines' }
  ]
};
