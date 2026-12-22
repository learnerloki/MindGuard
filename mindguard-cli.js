/**
 * Management CLI commands for MindGuard (Node.js):
 *   node mindguard-cli.js seed-demo
 *   node mindguard-cli.js create-admin you@example.com
 *   node mindguard-cli.js train
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const config = require('./src/app-config');
const db = require('./src/sqlite-database');
const { emailFingerprint, encryptText, decryptText, hashPassword, passwordProblems } = require('./src/crypto-security');
const { seedDemo, DEMO_EMAIL, DEMO_PASSWORD } = require('./src/services/demo-seed.service');
const classifier = require('./src/ml/text-risk-classifier');

const args = process.argv.slice(2);
const command = args[0];

function promptHidden(query) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: Boolean(process.stdin.isTTY)
    });
    if (process.stdin.isTTY) {
      const origWrite = rl._writeToOutput.bind(rl);
      rl.stdoutMuted = false;
      rl._writeToOutput = (str) => {
        if (rl.stdoutMuted && str !== '\n' && str !== '\r\n') return;
        origWrite(str);
      };
      rl.question(query, (answer) => {
        rl.stdoutMuted = false;
        process.stdout.write('\n');
        rl.close();
        resolve(answer);
      });
      rl.stdoutMuted = true;
    } else {
      rl.question(query, (answer) => {
        rl.close();
        resolve(answer);
      });
    }
  });
}

async function createAdmin(email) {
  if (!email || !email.includes('@')) {
    console.error('Please specify a valid email address.');
    process.exit(1);
  }
  const pw = await promptHidden('Admin password: ');
  const problems = passwordProblems(pw);
  if (problems.length) {
    console.error('Password rejected:', problems.join(' '));
    process.exit(1);
  }

  const fp = emailFingerprint(email);
  const emailEnc = encryptText(email.toLowerCase());
  const pwHash = hashPassword(pw);

  db.transaction(() => {
    const existing = db.prepare('SELECT id FROM users WHERE email_fp = ?').get(fp);
    let targetId;
    let detail;
    if (existing) {
      db.prepare(`
        UPDATE users
        SET role = 'admin', password_hash = ?, failed_logins = 0, locked_until = NULL
        WHERE id = ?
      `).run(pwHash, existing.id);
      targetId = existing.id;
      detail = 'promoted_existing_admin';
    } else {
      const info = db.prepare(`
        INSERT INTO users (display_name, email_fp, email_enc, password_hash, role, failed_logins, consent_at, created_at)
        VALUES (?, ?, ?, ?, 'admin', 0, datetime('now'), datetime('now'))
      `).run('Administrator', fp, emailEnc, pwHash);
      targetId = info.lastInsertRowid;
      detail = 'created_admin';
    }
    db.prepare(`
      INSERT INTO audit_log (at, event, user_id, ip, detail)
      VALUES (datetime('now'), 'cli_create_admin', ?, NULL, ?)
    `).run(targetId, detail);
  })();
  console.log('Admin ready:', email);
}

function sha256Hex(val) {
  return crypto.createHash('sha256').update(String(val ?? ''), 'utf8').digest('hex');
}

function collectEncryptedChecksums(targetDb, decryptFn) {
  const map = {};
  let decryptFailures = 0;
  const users = targetDb.prepare('SELECT id, email_enc FROM users ORDER BY id ASC').all();
  for (const u of users) {
    map[`users:${u.id}:email_enc`] = sha256Hex(u.email_enc);
    if (decryptFn && decryptFn(u.email_enc).startsWith('[unreadable:')) decryptFailures++;
  }
  const checkins = targetDb.prepare(
    'SELECT id, text_enc, emotions_json, explanation_json, suggestions_json FROM checkins ORDER BY id ASC'
  ).all();
  for (const c of checkins) {
    for (const col of ['text_enc', 'emotions_json', 'explanation_json', 'suggestions_json']) {
      map[`checkins:${c.id}:${col}`] = sha256Hex(c[col]);
      if (decryptFn && c[col] && decryptFn(c[col]).startsWith('[unreadable:')) decryptFailures++;
    }
  }
  return {
    counts: {
      users: users.length,
      checkins: checkins.length,
      audit_log: targetDb.prepare('SELECT COUNT(*) AS c FROM audit_log').get().c
    },
    checksums: map,
    decryptFailures
  };
}

function normTs(col) {
  return `CASE WHEN ${col} IS NULL THEN NULL ELSE rtrim(replace(${col}, 'T', ' '), 'Z') END`;
}

function migrateToV1(targetDb, opts = {}) {
  const decryptFn = opts.decryptText || null;
  const version = targetDb.pragma('user_version', { simple: true });
  if (version > 1) {
    throw new Error(`Refusing to migrate: database user_version=${version} is newer than supported v1.`);
  }
  if (version === 1) {
    return { status: 'already_migrated', version: 1 };
  }

  const baseline = collectEncryptedChecksums(targetDb, decryptFn);
  const maxUserId = targetDb.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM users').get().m;
  const maxAuditUserId = targetDb.prepare('SELECT COALESCE(MAX(user_id), 0) AS m FROM audit_log').get().m;
  const maxCheckinId = targetDb.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM checkins').get().m;
  const maxAuditId = targetDb.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM audit_log').get().m;
  const targetUserSeq = Math.max(maxUserId, maxAuditUserId);

  const prevFk = targetDb.pragma('foreign_keys', { simple: true });
  targetDb.pragma('foreign_keys = OFF');
  try {
    targetDb.transaction(() => {
      targetDb.exec(`
        CREATE TABLE users_new (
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

        CREATE TABLE checkins_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL REFERENCES users_new(id) ON DELETE CASCADE,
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

        CREATE TABLE audit_log_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          at TEXT NOT NULL DEFAULT (datetime('now')),
          user_id INTEGER,
          event TEXT NOT NULL,
          ip TEXT,
          detail TEXT
        );
      `);

      // Explicit column lists preserve mapping even if legacy column order differs.
      // Preserve 26-char microseconds; normalize only ISO 'T' separator and trailing 'Z'.
      targetDb.exec(`
        INSERT INTO users_new (
          id, display_name, email_fp, email_enc, password_hash,
          role, failed_logins, locked_until, consent_at, created_at
        )
        SELECT
          id, display_name, email_fp, email_enc, password_hash,
          role, failed_logins, ${normTs('locked_until')}, ${normTs('consent_at')}, ${normTs('created_at')}
        FROM users;

        INSERT INTO checkins_new (
          id, user_id, created_at, text_enc, mood, sleep_hours, stress,
          ml_probability, risk_score, risk_level, crisis_flag,
          dominant_emotion, emotions_json, explanation_json, suggestions_json
        )
        SELECT
          id, user_id, ${normTs('created_at')}, text_enc, mood, sleep_hours, stress,
          ml_probability, risk_score, risk_level, crisis_flag,
          dominant_emotion, emotions_json, explanation_json, suggestions_json
        FROM checkins;

        INSERT INTO audit_log_new (id, at, user_id, event, ip, detail)
        SELECT id, ${normTs('at')}, user_id, event, ip, detail
        FROM audit_log;
      `);

      targetDb.exec(`
        DROP TABLE checkins;
        DROP TABLE audit_log;
        DROP TABLE users;

        ALTER TABLE users_new RENAME TO users;
        ALTER TABLE checkins_new RENAME TO checkins;
        ALTER TABLE audit_log_new RENAME TO audit_log;

        CREATE INDEX idx_checkins_user_created ON checkins(user_id, created_at);
        CREATE INDEX idx_audit_at ON audit_log(at);
      `);

      // Seed sqlite_sequence past deleted users referenced by audit_log so IDs are never reused.
      const setSeq = (table, seq) => {
        if (seq > 0) {
          targetDb.prepare('DELETE FROM sqlite_sequence WHERE name = ?').run(table);
          targetDb.prepare('INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)').run(table, seq);
        }
      };
      setSeq('users', targetUserSeq);
      setSeq('checkins', maxCheckinId);
      setSeq('audit_log', maxAuditId);

      targetDb.pragma('user_version = 1');
    })();
  } finally {
    targetDb.pragma(`foreign_keys = ${prevFk ? 'ON' : 'OFF'}`);
  }

  // Post-commit verification (with foreign_keys restored)
  const integrity = targetDb.pragma('integrity_check');
  if (!integrity.length || integrity[0].integrity_check !== 'ok') {
    throw new Error(`Post-migration integrity_check failed: ${JSON.stringify(integrity)}`);
  }
  const fkErrors = targetDb.pragma('foreign_key_check');
  if (fkErrors.length) {
    throw new Error(`Post-migration foreign_key_check failed: ${JSON.stringify(fkErrors)}`);
  }
  const ckFks = targetDb.pragma('foreign_key_list(checkins)');
  if (ckFks.length !== 1 || ckFks[0].table !== 'users' || ckFks[0].on_delete !== 'CASCADE') {
    throw new Error(`Unexpected checkins FK after rebuild: ${JSON.stringify(ckFks)}`);
  }
  if (targetDb.pragma('foreign_key_list(audit_log)').length !== 0) {
    throw new Error('Unexpected FK found on audit_log after rebuild.');
  }

  const after = collectEncryptedChecksums(targetDb, decryptFn);
  if (JSON.stringify(after.counts) !== JSON.stringify(baseline.counts)) {
    throw new Error(`Row count mismatch: before=${JSON.stringify(baseline.counts)} after=${JSON.stringify(after.counts)}`);
  }
  if (JSON.stringify(after.checksums) !== JSON.stringify(baseline.checksums)) {
    throw new Error('Encrypted field checksum mismatch after migration.');
  }
  if (after.decryptFailures > baseline.decryptFailures) {
    throw new Error(`Decrypt failures increased: before=${baseline.decryptFailures} after=${after.decryptFailures}`);
  }

  const cp = targetDb.pragma('wal_checkpoint(TRUNCATE)');
  const cpRow = Array.isArray(cp) ? cp[0] : cp;
  if (cpRow && cpRow.busy) {
    console.warn('[MindGuard] WAL checkpoint busy after migration:', cpRow);
  }

  return {
    status: 'migrated',
    version: 1,
    counts: after.counts,
    userSeq: targetUserSeq,
    decryptFailures: after.decryptFailures
  };
}

async function runMigrateCommand(backupDirArg) {
  const version = db.pragma('user_version', { simple: true });
  if (version > 1) {
    throw new Error(`Refusing to migrate: database user_version=${version} is newer than supported v1.`);
  }
  if (version === 1) {
    console.log('Database already migrated (user_version=1); nothing to do.');
    db.close();
    return;
  }

  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = backupDirArg
    ? path.resolve(backupDirArg)
    : path.join(os.homedir(), '.mindguard-backups', `pre-v1-${ts}`);
  fs.mkdirSync(backupDir, { recursive: true });

  const backupDbPath = path.join(backupDir, 'mindguard.db');
  await db.backup(backupDbPath);

  for (const keyFile of ['.field_key', '.secret_key']) {
    const src = path.join(config.DATA_DIR, keyFile);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(backupDir, keyFile));
    }
  }

  const pre = collectEncryptedChecksums(db, decryptText);
  fs.writeFileSync(path.join(backupDir, 'checksums.json'), JSON.stringify(pre, null, 2), 'utf8');

  const result = migrateToV1(db, { decryptText });
  db.close();
  console.log('Migration complete:', { ...result, backupDir });
}

async function main() {
  if (command === 'seed-demo') {
    seedDemo();
    console.log(`Demo account created: ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
  } else if (command === 'create-admin' && args[1]) {
    await createAdmin(args[1]);
  } else if (command === 'train') {
    const m = classifier.train(true);
    console.log('Trained:', m.meta, m.metrics.holdout);
  } else if (command === 'migrate') {
    const dirIdx = args.indexOf('--backup-dir');
    const backupDirArg = dirIdx !== -1 ? args[dirIdx + 1] : null;
    await runMigrateCommand(backupDirArg);
  } else {
    console.log(`Usage:
  node mindguard-cli.js seed-demo                        (demo@mindguard.local / DemoPass2026)
  node mindguard-cli.js create-admin you@example.com     (prompts for password)
  node mindguard-cli.js train                            (retrain and re-sign model)
  node mindguard-cli.js migrate [--backup-dir <path>]    (backup & migrate SQLite DB to v1)`);
  }
}

if (require.main === module) {
  main().catch(err => {
    console.error('Error:', err);
    process.exit(1);
  });
}

module.exports = {
  collectEncryptedChecksums,
  migrateToV1,
  runMigrateCommand
};
