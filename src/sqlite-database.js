/**
 * SQLite database setup and migration schema using better-sqlite3.
 */
const Database = require('better-sqlite3');
const config = require('./app-config');

const db = new Database(config.DB_PATH);
db.pragma('busy_timeout = 5000');
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      display_name TEXT NOT NULL,
      email_fp TEXT NOT NULL UNIQUE,
      email_enc TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'admin')),
      failed_logins INTEGER NOT NULL DEFAULT 0 CHECK (typeof(failed_logins) = 'integer' AND failed_logins >= 0),
      locked_until TEXT,
      consent_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS checkins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      text_enc TEXT NOT NULL,
      mood INTEGER NOT NULL CHECK (typeof(mood) = 'integer' AND mood BETWEEN 1 AND 5),
      sleep_hours REAL CHECK (sleep_hours IS NULL OR (sleep_hours >= 0 AND sleep_hours <= 24)),
      stress INTEGER CHECK (stress IS NULL OR (typeof(stress) = 'integer' AND stress BETWEEN 1 AND 5)),
      ml_probability REAL NOT NULL CHECK (ml_probability >= 0 AND ml_probability <= 1),
      risk_score REAL NOT NULL CHECK (risk_score >= 0 AND risk_score <= 100),
      risk_level TEXT NOT NULL CHECK (risk_level IN ('low', 'moderate', 'elevated', 'high')),
      crisis_flag INTEGER NOT NULL DEFAULT 0 CHECK (typeof(crisis_flag) = 'integer' AND crisis_flag IN (0, 1)),
      dominant_emotion TEXT,
      emotions_json TEXT,
      explanation_json TEXT,
      suggestions_json TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_checkins_user_created ON checkins(user_id, created_at);

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL DEFAULT (datetime('now')),
      user_id INTEGER,
      event TEXT NOT NULL,
      ip TEXT,
      detail TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at);
  `);
}

initSchema();

module.exports = db;
