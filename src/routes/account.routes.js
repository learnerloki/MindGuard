/**
 * Account management: export my data (JSON) and permanent deletion.
 */
const express = require('express');
const router = express.Router();
const db = require('../sqlite-database');
const { requireUser, flash, clientIp } = require('../middleware/auth-guard.middleware');
const {
  decryptText,
  decryptJson,
  parseUtcDate,
  verifyPassword,
  passwordProblems,
  hashPassword,
  asStr,
  passwordVersion,
  verifyCsrf
} = require('../crypto-security');
const { audit, userCheckins, countUserCheckins } = require('../services/checkin-records.service');

function renderAccountPage(req, res, status, errors = []) {
  return res.status(status).render('account-settings.view.html', {
    user: {
      ...req.user,
      created_at: parseUtcDate(req.user.created_at) || req.user.created_at
    },
    email: decryptText(req.user.email_enc),
    checkin_count: countUserCheckins(req.user.id),
    errors
  });
}

router.get('/account', requireUser, (req, res) => {
  return renderAccountPage(req, res, 200, []);
});

router.get('/account/export', requireUser, (req, res) => {
  const checkins = userCheckins(req.user.id);
  const email = decryptText(req.user.email_enc);

  const exportData = {
    user_id: req.user.id,
    display_name: req.user.display_name,
    email,
    created_at: req.user.created_at,
    check_ins: checkins.map(c => ({
      id: c.id,
      created_at: c.created_at,
      text: decryptText(c.text_enc),
      mood: c.mood,
      stress: c.stress,
      sleep_hours: c.sleep_hours,
      risk_score: c.risk_score,
      risk_level: c.risk_level,
      ml_probability: c.ml_probability,
      crisis_flag: !!c.crisis_flag,
      dominant_emotion: c.dominant_emotion,
      emotions: decryptJson(c.emotions_json, {}),
      explanation: decryptJson(c.explanation_json, {}),
      suggestions: decryptJson(c.suggestions_json, {})
    }))
  };

  audit('account_export', req.user.id, clientIp(req));
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="mindguard_data_${req.user.id}.json"`);
  res.send(JSON.stringify(exportData, null, 2));
});

router.post('/account/password', requireUser, verifyCsrf, (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const current = asStr(body.current);
  const newPwd = asStr(body.new);
  const confirm = asStr(body.confirm);
  const ip = clientIp(req);
  const errors = [];

  if (!verifyPassword(current, req.user.password_hash)) {
    audit('account_password_failed', req.user.id, ip);
    errors.push('Current password is incorrect.');
  }
  if (newPwd !== confirm) {
    errors.push('The new passwords do not match.');
  }
  errors.push(...passwordProblems(newPwd));
  if (!errors.length && newPwd === current) {
    errors.push('Choose a new password different from your current password.');
  }

  if (errors.length) {
    return renderAccountPage(req, res, 400, errors);
  }

  const newHash = hashPassword(newPwd);
  db.transaction(() => {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, req.user.id);
    audit('account_password_changed', req.user.id, ip);
  })();
  req.session = {
    uid: req.user.id,
    seen: Math.floor(Date.now() / 1000),
    pv: passwordVersion(newHash)
  };
  flash(req, 'Password updated.', 'ok');
  res.redirect(303, '/account');
});

router.post('/account/delete', requireUser, verifyCsrf, (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const password = asStr(body.password);
  const ip = clientIp(req);

  if (!verifyPassword(password, req.user.password_hash)) {
    audit('account_delete_failed_password', req.user.id, ip);
    return renderAccountPage(req, res, 400, ['Password incorrect. Please try again.']);
  }

  const uid = req.user.id;
  // checkins rows cascade-delete via FOREIGN KEY ON DELETE CASCADE.
  db.transaction(() => {
    db.prepare('DELETE FROM users WHERE id = ?').run(uid);
    audit('account_deleted', uid, ip);
  })();

  req.session = null;
  res.redirect(303, '/');
});

module.exports = router;
