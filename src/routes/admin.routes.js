/**
 * Operator administrative view (aggregate counts & security audit log only).
 */
const express = require('express');
const router = express.Router();
const db = require('../sqlite-database');
const { requireAdmin, flash, clientIp, parsePositiveId } = require('../middleware/auth-guard.middleware');
const { verifyCsrf, parseUtcDate } = require('../crypto-security');
const { audit } = require('../services/checkin-records.service');

router.get('/admin', requireAdmin, (req, res) => {
  const userCount = db.prepare('SELECT COUNT(*) as count FROM users').get().count;
  const checkinCount = db.prepare('SELECT COUNT(*) as count FROM checkins').get().count;
  const checkins30d = db.prepare("SELECT COUNT(*) as count FROM checkins WHERE created_at >= datetime('now', '-30 days')").get().count;
  const crisis30d = db.prepare("SELECT COUNT(*) as count FROM checkins WHERE crisis_flag = 1 AND created_at >= datetime('now', '-30 days')").get().count;
  const failed24h = db.prepare("SELECT COUNT(*) as count FROM audit_log WHERE event IN ('login_failed', 'login_failed_unknown') AND at >= datetime('now', '-24 hours')").get().count;

  const levelRows = db.prepare(`
    SELECT risk_level, COUNT(*) as count
    FROM checkins
    WHERE created_at >= datetime('now', '-30 days')
    GROUP BY risk_level
  `).all();
  const levelCounts = { low: 0, moderate: 0, elevated: 0, high: 0 };
  for (const r of levelRows) {
    levelCounts[r.risk_level] = r.count;
  }

  const now = new Date();
  const locked = db.prepare('SELECT id, locked_until FROM users WHERE locked_until IS NOT NULL ORDER BY id ASC').all()
    .map(u => ({ id: u.id, locked_until: parseUtcDate(u.locked_until) }))
    .filter(u => u.locked_until && u.locked_until > now);

  const log = db.prepare(`
    SELECT * FROM audit_log
    ORDER BY at DESC, id DESC
    LIMIT 60
  `).all().map(l => ({
    ...l,
    at: parseUtcDate(l.at) || new Date(l.at)
  }));

  res.render('admin-operations.view.html', {
    stats: {
      users: userCount,
      checkins: checkinCount,
      checkins_30d: checkins30d,
      crisis_30d: crisis30d,
      failed_24h: failed24h,
      locked: locked.length,
      levels: levelCounts
    },
    locked,
    log
  });
});

router.post('/admin/unlock/:id', requireAdmin, verifyCsrf, (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (id === null) {
    flash(req, 'Invalid account ID.', 'err');
    return res.redirect(303, '/admin');
  }
  const target = db.prepare('SELECT id FROM users WHERE id = ?').get(id);
  if (target) {
    db.prepare('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?').run(id);
    audit('admin_unlock_user', req.user.id, clientIp(req), `unlocked_user=${id}`);
    flash(req, `Lockout cleared for user #${id}.`, 'ok');
  }
  res.redirect(303, '/admin');
});

module.exports = router;
