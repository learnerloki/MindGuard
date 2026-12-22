/**
 * Check-in, history, and dashboard routes.
 */
const express = require('express');
const router = express.Router();
const db = require('../sqlite-database');
const config = require('../app-config');
const { requireUser, flash, clientIp, parsePositiveId } = require('../middleware/auth-guard.middleware');
const { rateLimit, verifyCsrf, parseUtcDate, asStr } = require('../crypto-security');
const { audit, userCheckins, userScoreHistory, saveCheckin, loadCheckin } = require('../services/checkin-records.service');
const analytics = require('../services/trend-analytics.service');
const { LEVEL_LABEL } = require('../services/risk-fusion.service');

router.get('/checkin', requireUser, (req, res) => {
  res.render('new-checkin-form.view.html', {
    errors: [],
    form: {},
    min_chars: config.MIN_TEXT_CHARS,
    max_chars: config.MAX_TEXT_CHARS
  });
});

router.post('/checkin', requireUser, rateLimit, verifyCsrf, (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const text = asStr(body.text);
  const mood = asStr(body.mood);
  const stress = asStr(body.stress);
  const sleep_hours = asStr(body.sleep_hours);
  const textClean = text.trim();
  const errors = [];

  if (textClean.length < config.MIN_TEXT_CHARS) {
    errors.push(`Write at least ${config.MIN_TEXT_CHARS} characters so the analysis has something to work with.`);
  }
  if (textClean.length > config.MAX_TEXT_CHARS) {
    errors.push(`Please keep it under ${config.MAX_TEXT_CHARS} characters.`);
  }

  const moodInt = parseInt(mood, 10);
  if (isNaN(moodInt) || moodInt < 1 || moodInt > 5) {
    errors.push('Choose how your mood feels right now (1 to 5).');
  }

  let stressInt = null;
  if (stress && stress.trim()) {
    stressInt = parseInt(stress.trim(), 10);
    if (isNaN(stressInt) || stressInt < 1 || stressInt > 5) {
      errors.push('Stress must be between 1 and 5.');
    }
  }

  let sleepFloat = null;
  if (sleep_hours && sleep_hours.trim()) {
    sleepFloat = parseFloat(sleep_hours.trim());
    if (isNaN(sleepFloat) || sleepFloat < 0 || sleepFloat > 24) {
      errors.push('Sleep hours must be a number between 0 and 24.');
    }
  }

  if (errors.length) {
    return res.status(400).render('new-checkin-form.view.html', {
      errors,
      form: { text: textClean, mood, stress, sleep_hours },
      min_chars: config.MIN_TEXT_CHARS,
      max_chars: config.MAX_TEXT_CHARS
    });
  }

  const row = saveCheckin(req.user, textClean, moodInt, stressInt, sleepFloat);
  audit('checkin_created', req.user.id, clientIp(req), `level=${row.risk_level}`);
  res.redirect(303, `/checkin/${row.id}`);
});

router.get('/checkin/:id', requireUser, (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (id === null) {
    return res.status(404).render('error-status.view.html', {
      code: 404,
      message: 'That check-in was not found.'
    });
  }
  const { row, data } = loadCheckin(req.user.id, id);
  if (!row) {
    return res.status(404).render('error-status.view.html', {
      code: 404,
      message: 'That check-in was not found.'
    });
  }

  const rowCreatedAt = parseUtcDate(row.created_at) || new Date(row.created_at);
  const allPrior = userScoreHistory(req.user.id)
    .filter(c => {
      const dt = parseUtcDate(c.created_at);
      return dt && (dt < rowCreatedAt || (dt.getTime() === rowCreatedAt.getTime() && c.id < row.id));
    })
    .map(c => c.risk_score);

  const prevScore = allPrior.length ? allPrior[allPrior.length - 1] : null;
  const trendInfo = analytics.trend([...allPrior, row.risk_score]);

  // Convert row created_at to Date object for strftime filter
  row.created_at = rowCreatedAt;

  res.render('checkin-analysis-result.view.html', {
    c: row,
    d: data,
    level_label: LEVEL_LABEL[row.risk_level] || row.risk_level,
    previous: prevScore,
    trend: trendInfo
  });
});

router.post('/checkin/:id/delete', requireUser, verifyCsrf, (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (id !== null) {
    const deleted = db.transaction(() => {
      const info = db.prepare('DELETE FROM checkins WHERE id = ? AND user_id = ?').run(id, req.user.id);
      if (info.changes > 0) {
        audit('checkin_deleted', req.user.id, clientIp(req));
        return true;
      }
      return false;
    })();
    if (deleted) {
      flash(req, 'Check-in deleted.', 'ok');
    }
  }
  res.redirect(303, '/history');
});

router.get('/history', requireUser, (req, res) => {
  const level = (req.query.level || '').trim();
  const pageParam = parseInt(req.query.page, 10);
  const per = 15;

  let countSql = 'SELECT COUNT(*) as count FROM checkins WHERE user_id = ?';
  const countParams = [req.user.id];
  if (level && level in LEVEL_LABEL) {
    countSql += ' AND risk_level = ?';
    countParams.push(level);
  }
  const total = db.prepare(countSql).get(...countParams).count;

  const pages = Math.max(1, Math.ceil(total / per));
  const page = Math.min(Math.max(1, isNaN(pageParam) ? 1 : pageParam), pages);
  const offset = (page - 1) * per;

  let querySql = `
    SELECT id, created_at, risk_level, crisis_flag, risk_score, mood, dominant_emotion
    FROM checkins
    WHERE user_id = ?
  `;
  const queryParams = [req.user.id];
  if (level && level in LEVEL_LABEL) {
    querySql += ' AND risk_level = ?';
    queryParams.push(level);
  }
  querySql += ' ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?';
  queryParams.push(per, offset);

  const rows = db.prepare(querySql).all(...queryParams).map(r => ({
    ...r,
    created_at: parseUtcDate(r.created_at) || new Date(r.created_at)
  }));

  res.render('checkin-history.view.html', {
    rows,
    page,
    pages,
    total,
    level,
    labels: LEVEL_LABEL
  });
});

router.get('/dashboard', requireUser, (req, res) => {
  const checkins = userCheckins(req.user.id);
  const dash = analytics.buildDashboard(checkins);
  res.render('wellbeing-dashboard.view.html', {
    dash,
    labels: LEVEL_LABEL
  });
});

module.exports = router;
