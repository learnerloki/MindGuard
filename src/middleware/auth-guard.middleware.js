/**
 * Auth middlewares and template rendering utilities.
 */
const db = require('../sqlite-database');
const config = require('../app-config');
const { csrfToken, passwordVersion } = require('../crypto-security');

function flash(req, message, kind = 'info') {
  if (!req.session) req.session = {};
  if (!req.session.flashes) req.session.flashes = [];
  req.session.flashes.push({ m: message, k: kind });
}

function popFlashes(req) {
  if (!req.session || !req.session.flashes) return [];
  const flashes = req.session.flashes;
  req.session.flashes = [];
  return flashes;
}

function clientIp(req) {
  return req.ip || (req.socket && req.socket.remoteAddress) || (req.connection && req.connection.remoteAddress) || 'unknown';
}

function parsePositiveId(raw) {
  const str = typeof raw === 'string' ? raw : '';
  if (!/^\d+$/.test(str)) return null;
  const id = Number(str);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return id;
}

function attachUser(req, res, next) {
  res.locals.app_name = config.APP_NAME;
  res.locals.app_tagline = config.APP_TAGLINE;
  res.locals.crisis_resources = config.CRISIS_RESOURCES;
  res.locals.path = req.path;
  res.locals.csrf = csrfToken(req);

  const uid = req.session && req.session.uid;
  if (!uid) {
    req.user = null;
    res.locals.user = null;
    res.locals.flashes = popFlashes(req);
    return next();
  }

  const now = Math.floor(Date.now() / 1000);
  const seen = req.session.seen || 0;
  if (now - seen > (config.SESSION_MAX_AGE / 1000)) {
    req.session = null;
    req.user = null;
    res.locals.user = null;
    res.locals.flashes = popFlashes(req);
    return next();
  }

  const user = db.prepare(
    'SELECT id, display_name, email_enc, password_hash, role, created_at FROM users WHERE id = ?'
  ).get(uid);
  const expectedPv = user ? passwordVersion(user.password_hash) : null;
  if (!user || !req.session.pv || req.session.pv !== expectedPv) {
    req.session = null;
    req.user = null;
    res.locals.user = null;
    res.locals.flashes = popFlashes(req);
    return next();
  }

  req.session.seen = now; // Sliding idle window
  req.user = user;
  res.locals.user = user;
  res.locals.flashes = popFlashes(req);
  next();
}

function requireUser(req, res, next) {
  if (!req.user) {
    return res.redirect(303, '/login');
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.redirect(303, '/login');
  }
  if (req.user.role !== 'admin') {
    return res.status(403).render('error-status.view.html', {
      code: 403,
      message: 'You do not have access to that page.'
    });
  }
  next();
}

module.exports = {
  flash,
  popFlashes,
  clientIp,
  parsePositiveId,
  attachUser,
  requireUser,
  requireAdmin
};
