/**
 * Authentication routes: login, register, lockout, and logout.
 */
const express = require('express');
const router = express.Router();
const db = require('../sqlite-database');
const config = require('../app-config');
const {
  emailFingerprint,
  encryptText,
  hashPassword,
  verifyPassword,
  passwordProblems,
  parseUtcDate,
  asStr,
  passwordVersion,
  rateLimit,
  verifyCsrf
} = require('../crypto-security');
const { audit } = require('../services/checkin-records.service');
const { flash, clientIp } = require('../middleware/auth-guard.middleware');

router.get('/login', (req, res) => {
  if (req.user) return res.redirect(303, '/dashboard');
  res.render('sign-in.view.html', { errors: [], email: '' });
});

router.post('/login', rateLimit, verifyCsrf, (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const email = asStr(body.email).trim().toLowerCase();
  const password = asStr(body.password);
  const ip = clientIp(req);

  const fp = emailFingerprint(email);
  const user = db.prepare('SELECT * FROM users WHERE email_fp = ?').get(fp);

  const now = new Date();
  const lockedUntil = user && user.locked_until ? parseUtcDate(user.locked_until) : null;
  if (lockedUntil && lockedUntil > now) {
    audit('login_blocked_locked', user.id, ip);
    return res.status(429).render('sign-in.view.html', {
      errors: [`Account temporarily locked. Please try again in ${Math.max(1, Math.ceil((lockedUntil - now) / 60000))} minutes.`],
      email
    });
  }

  const ok = user && verifyPassword(password, user.password_hash);
  if (!ok) {
    if (user) {
      const prevAttempts = (user.locked_until && (!lockedUntil || lockedUntil <= now))
        ? 0
        : (user.failed_logins || 0);
      const attempts = prevAttempts + 1;
      let lockedStr = null;
      if (attempts >= config.LOGIN_MAX_ATTEMPTS) {
        const lockDate = new Date(now.getTime() + config.LOGIN_LOCK_MINUTES * 60000);
        lockedStr = lockDate.toISOString().replace('T', ' ').substring(0, 19);
      }
      db.prepare(`
        UPDATE users
        SET failed_logins = ?, locked_until = ?
        WHERE id = ?
      `).run(attempts, lockedStr, user.id);
      audit('login_failed', user.id, ip, `attempt=${attempts}`);
    } else {
      audit('login_failed_unknown', null, ip);
    }
    return res.status(400).render('sign-in.view.html', {
      errors: ['The email and password do not match.'],
      email
    });
  }

  // Login successful
  db.transaction(() => {
    db.prepare(`
      UPDATE users
      SET failed_logins = 0, locked_until = NULL
      WHERE id = ?
    `).run(user.id);
    audit('login_success', user.id, ip);
  })();

  req.session = {
    uid: user.id,
    seen: Math.floor(Date.now() / 1000),
    pv: passwordVersion(user.password_hash)
  };

  res.redirect(303, '/dashboard');
});

router.get('/register', (req, res) => {
  if (req.user) return res.redirect(303, '/dashboard');
  res.render('create-account.view.html', { errors: [], form: {} });
});

router.post('/register', rateLimit, verifyCsrf, (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const display_name = asStr(body.display_name);
  const email = asStr(body.email);
  const password = asStr(body.password);
  const confirm = asStr(body.confirm);
  const consent = asStr(body.consent);
  const nameClean = display_name.trim().substring(0, 80);
  const emailClean = email.trim().toLowerCase();
  const ip = clientIp(req);
  const errors = [];

  if (nameClean.length < 2) {
    errors.push('Enter a display name or nickname (at least 2 characters).');
  }
  if (!emailClean.includes('@') || !emailClean.includes('.')) {
    errors.push('Enter a valid email address.');
  }
  if (password !== confirm) {
    errors.push('The passwords do not match.');
  }
  errors.push(...passwordProblems(password));
  if (consent !== 'yes') {
    errors.push('You must confirm you understand this is a screening aid and not medical care.');
  }

  const fp = emailFingerprint(emailClean);
  const existing = db.prepare('SELECT id FROM users WHERE email_fp = ?').get(fp);
  if (existing) {
    errors.push('An account with that email already exists.');
  }

  if (errors.length) {
    return res.status(400).render('create-account.view.html', {
      errors,
      form: { display_name: nameClean, email: emailClean }
    });
  }

  // Compute encryption & scrypt hash outside the DB transaction to avoid holding the write lock.
  const emailEnc = encryptText(emailClean);
  const pwHash = hashPassword(password);

  let newUser;
  try {
    newUser = db.transaction(() => {
      const info = db.prepare(`
        INSERT INTO users (display_name, email_fp, email_enc, password_hash, role, failed_logins, consent_at, created_at)
        VALUES (?, ?, ?, ?, 'student', 0, datetime('now'), datetime('now'))
      `).run(nameClean, fp, emailEnc, pwHash);

      const created = db.prepare('SELECT id, password_hash FROM users WHERE id = ?').get(info.lastInsertRowid);
      audit('register', created.id, ip);
      return created;
    })();
  } catch (err) {
    if (err && err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(400).render('create-account.view.html', {
        errors: ['An account with that email already exists.'],
        form: { display_name: nameClean, email: emailClean }
      });
    }
    throw err;
  }

  req.session = {
    uid: newUser.id,
    seen: Math.floor(Date.now() / 1000),
    pv: passwordVersion(newUser.password_hash)
  };

  flash(req, 'Welcome to MindGuard! Your private journal and trend analysis are ready.', 'ok');
  res.redirect(303, '/checkin');
});

router.post('/logout', verifyCsrf, (req, res) => {
  const uid = req.user ? req.user.id : null;
  if (uid) {
    audit('logout', uid, clientIp(req));
  }
  req.session = null;
  res.redirect(303, '/');
});

module.exports = router;
