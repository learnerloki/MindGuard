/**
 * Cybersecurity layer: password hashing (scrypt), field encryption (Fernet),
 * CSRF protection, rate limiting, and security headers.
 */
const crypto = require('crypto');
const config = require('./app-config');

// ------------------------------------------------------------- Passwords (scrypt)
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const dk = crypto.scryptSync(password, salt, 32, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 64 * 1024 * 1024
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('hex')}$${dk.toString('hex')}`;
}

function verifyPassword(password, stored) {
  try {
    const parts = stored.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const [_, nStr, rStr, pStr, saltHex, dkHex] = parts;
    const salt = Buffer.from(saltHex, 'hex');
    const dkExpected = Buffer.from(dkHex, 'hex');
    const dk = crypto.scryptSync(password, salt, 32, {
      N: parseInt(nStr, 10),
      r: parseInt(rStr, 10),
      p: parseInt(pStr, 10),
      maxmem: 64 * 1024 * 1024
    });
    return crypto.timingSafeEqual(dkExpected, dk);
  } catch (e) {
    return false;
  }
}

function passwordProblems(password) {
  const problems = [];
  if (!password || password.length < config.PASSWORD_MIN_LENGTH) {
    problems.push(`Use at least ${config.PASSWORD_MIN_LENGTH} characters.`);
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password)) {
    problems.push('Mix upper and lower case letters.');
  }
  if (!/\d/.test(password)) {
    problems.push('Include at least one number.');
  }
  const common = new Set(['password123', 'qwerty12345', '1234567890']);
  if (common.has(password.toLowerCase())) {
    problems.push('That password is too common.');
  }
  return problems;
}

// ------------------------------------------------------- Field Encryption (Fernet)
// Fernet key: 32 bytes URL-safe base64
function getFernetKeys() {
  const b64 = config.FIELD_ENCRYPTION_KEY.replace(/-/g, '+').replace(/_/g, '/');
  const raw = Buffer.from(b64, 'base64');
  if (raw.length !== 32) {
    throw new Error('FIELD_ENCRYPTION_KEY must decode to 32 bytes.');
  }
  return {
    signingKey: raw.subarray(0, 16),
    encryptionKey: raw.subarray(16, 32)
  };
}

function encryptText(plain) {
  const { signingKey, encryptionKey } = getFernetKeys();
  const version = Buffer.from([0x80]);
  const time = Buffer.alloc(8);
  const now = BigInt(Math.floor(Date.now() / 1000));
  time.writeBigUInt64BE(now, 0);
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-128-cbc', encryptionKey, iv);
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const basic = Buffer.concat([version, time, iv, ciphertext]);
  const hmac = crypto.createHmac('sha256', signingKey).update(basic).digest();
  return Buffer.concat([basic, hmac]).toString('base64url');
}

function decryptText(tokenStr) {
  if (!tokenStr) return '';
  try {
    const { signingKey, encryptionKey } = getFernetKeys();
    const b64 = tokenStr.replace(/-/g, '+').replace(/_/g, '/');
    const token = Buffer.from(b64, 'base64');
    if (token.length < 57 || token[0] !== 0x80) return '[unreadable: invalid token]';
    const basic = token.subarray(0, token.length - 32);
    const expectedHmac = token.subarray(token.length - 32);
    const computedHmac = crypto.createHmac('sha256', signingKey).update(basic).digest();
    if (!crypto.timingSafeEqual(expectedHmac, computedHmac)) {
      return '[unreadable: encryption key changed]';
    }
    const iv = basic.subarray(9, 25);
    const ciphertext = basic.subarray(25);
    const decipher = crypto.createDecipheriv('aes-128-cbc', encryptionKey, iv);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch (e) {
    return '[unreadable: encryption key changed]';
  }
}

function decryptJson(tokenStr, fallback = {}) {
  if (!tokenStr) return fallback;
  try {
    const plain = decryptText(tokenStr);
    if (!plain) return fallback;
    return JSON.parse(plain);
  } catch (e) {
    return fallback;
  }
}

function parseUtcDate(val) {
  if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
  if (!val) return null;
  let str = String(val).trim();
  if (!str) return null;
  if (!str.includes('T') && str.includes(' ')) {
    str = str.replace(' ', 'T') + 'Z';
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    str = str + 'T00:00:00Z';
  } else if (!str.endsWith('Z') && !/[+-]\d{2}:?\d{2}$/.test(str)) {
    str = str + 'Z';
  }
  const d = new Date(str);
  return isNaN(d.getTime()) ? null : d;
}

function emailFingerprint(email) {
  return crypto.createHmac('sha256', config.SECRET_KEY)
    .update(email.trim().toLowerCase())
    .digest('hex');
}

// ------------------------------------------------------------- CSRF
function csrfToken(req) {
  if (!req.session) req.session = {};
  if (!req.session.csrf) {
    req.session.csrf = crypto.randomBytes(24).toString('base64url');
  }
  return req.session.csrf;
}

function verifyCsrf(req, res, next) {
  const sent = (req.body && req.body.csrf_token) || req.headers['x-csrf-token'] || '';
  const expected = (req.session && req.session.csrf) || '';
  if (!sent || !expected) {
    return res.status(403).render('error-status.view.html', {
      code: 403,
      message: 'Invalid or missing CSRF token.'
    });
  }
  const sentBuf = Buffer.from(String(sent));
  const expBuf = Buffer.from(String(expected));
  if (sentBuf.length !== expBuf.length || !crypto.timingSafeEqual(sentBuf, expBuf)) {
    return res.status(403).render('error-status.view.html', {
      code: 403,
      message: 'Invalid or missing CSRF token.'
    });
  }
  next();
}

// ------------------------------------------------------------- Rate Limiter
const hits = new Map();

function rateLimit(req, res, next) {
  const ip = req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
  const key = `${ip}:${req.path}`;
  const now = Date.now();
  if (hits.size > 1000) {
    for (const [k, ts] of hits.entries()) {
      if (!ts.length || now - ts[ts.length - 1] > 60000) {
        hits.delete(k);
      }
    }
  }
  const timestamps = hits.get(key) || [];
  while (timestamps.length && now - timestamps[0] > 60000) {
    timestamps.shift();
  }
  if (timestamps.length >= config.RATE_LIMIT_PER_MIN) {
    hits.set(key, timestamps);
    return res.status(429).render('error-status.view.html', {
      code: 429,
      message: 'Too many requests. Please slow down.'
    });
  }
  timestamps.push(now);
  hits.set(key, timestamps);
  next();
}

function resetRateLimits() {
  hits.clear();
}

function asStr(val) {
  return typeof val === 'string' ? val : '';
}

function passwordVersion(passwordHash) {
  if (!passwordHash) return '';
  return crypto.createHmac('sha256', String(config.SECRET_KEY))
    .update(String(passwordHash), 'utf8')
    .digest('hex')
    .slice(0, 16);
}

// ---------------------------------------------------------- Security Headers
function securityHeadersMiddleware(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; frame-ancestors 'none'; form-action 'self'"
  );
  if (config.COOKIE_SECURE) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  if (req.path.startsWith('/dashboard') || req.path.startsWith('/checkin') ||
      req.path.startsWith('/history') || req.path.startsWith('/account') ||
      req.path.startsWith('/admin')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
}

module.exports = {
  hashPassword,
  verifyPassword,
  passwordProblems,
  encryptText,
  decryptText,
  decryptJson,
  parseUtcDate,
  emailFingerprint,
  csrfToken,
  verifyCsrf,
  asStr,
  passwordVersion,
  rateLimit,
  resetRateLimits,
  securityHeadersMiddleware
};
