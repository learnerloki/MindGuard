/**
 * MindGuard Express Application.
 */
const express = require('express');
const path = require('path');
const nunjucks = require('nunjucks');
const cookieSession = require('cookie-session');
const config = require('./app-config');
const { securityHeadersMiddleware } = require('./crypto-security');
const { attachUser } = require('./middleware/auth-guard.middleware');
const pipeline = require('./services/analysis-pipeline.service');

const app = express();

// Initialize ML pipeline
pipeline.getModel();

// Nunjucks configuration
const env = nunjucks.configure(path.join(config.BASE_DIR, 'views'), {
  autoescape: true,
  express: app,
  watch: false
});

// Custom Nunjucks filters matching Jinja2
env.addFilter('round', function (val, prec) {
  if (val === undefined || val === null || isNaN(val)) return 0;
  const p = Math.pow(10, prec || 0);
  return Math.round(val * p) / p;
});

env.addFilter('int', function (val) {
  return parseInt(val, 10) || 0;
});

env.addFilter('tojson', function (val) {
  return new nunjucks.runtime.SafeString(
    JSON.stringify(val === undefined ? null : val).replace(/</g, '\\u003c')
  );
});

env.addFilter('format', function (fmt, val) {
  if (fmt.includes('%+.1f')) {
    const num = Number(val);
    return (num >= 0 ? '+' : '') + num.toFixed(1);
  }
  return String(val);
});

env.addFilter('sum', function (obj) {
  if (!obj) return 0;
  if (Array.isArray(obj)) return obj.reduce((a, b) => a + Number(b), 0);
  return Object.values(obj).reduce((a, b) => a + Number(b), 0);
});

// Polyfill strftime on Date and String prototypes for templates
Date.prototype.strftime = function (fmt) {
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = String(this.getUTCDate()).padStart(2, '0');
  const month = MONTHS[this.getUTCMonth()];
  const year = this.getUTCFullYear();
  const hours = String(this.getUTCHours()).padStart(2, '0');
  const mins = String(this.getUTCMinutes()).padStart(2, '0');
  const secs = String(this.getUTCSeconds()).padStart(2, '0');
  return fmt
    .replace('%d', day)
    .replace('%b', month)
    .replace('%Y', year)
    .replace('%H', hours)
    .replace('%M', mins)
    .replace('%S', secs);
};

String.prototype.strftime = function (fmt) {
  let str = this.trim();
  if (!str.includes('T') && str.includes(' ')) {
    str = str.replace(' ', 'T') + 'Z';
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    str = str + 'T00:00:00Z';
  } else if (!str.endsWith('Z') && !/[+-]\d{2}:?\d{2}$/.test(str)) {
    str = str + 'Z';
  }
  const d = new Date(str);
  if (isNaN(d.getTime())) return this;
  return d.strftime(fmt);
};

// Global template variables
env.addGlobal('app_name', config.APP_NAME);
env.addGlobal('app_tagline', config.APP_TAGLINE);
env.addGlobal('crisis_resources', config.CRISIS_RESOURCES);

// Middlewares
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(express.json());

app.use(cookieSession({
  name: config.SESSION_COOKIE,
  keys: [config.SECRET_KEY],
  maxAge: config.SESSION_MAX_AGE,
  sameSite: 'strict',
  secure: config.COOKIE_SECURE,
  httpOnly: true
}));

app.use(securityHeadersMiddleware);

// Static files
app.use('/static', express.static(path.join(config.BASE_DIR, 'public'), {
  maxAge: '1h'
}));

// User & CSRF context
app.use(attachUser);

// Routes
const pagesRouter = require('./routes/public-pages.routes');
const authRouter = require('./routes/authentication.routes');
const checkinRouter = require('./routes/checkin.routes');
const accountRouter = require('./routes/account.routes');
const adminRouter = require('./routes/admin.routes');

app.use('/', pagesRouter);
app.use('/', authRouter);
app.use('/', checkinRouter);
app.use('/', accountRouter);
app.use('/', adminRouter);

// 404 Handler
app.use((req, res) => {
  res.status(404).render('error-status.view.html', {
    code: 404,
    message: 'We could not find that page.'
  });
});

// Error Handler
app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500) {
    console.error(err);
  }
  const messages = {
    403: 'That request was blocked (security check failed). Go back, refresh the page and try again.',
    429: 'Too many requests. Please wait a minute.'
  };
  res.status(status).render('error-status.view.html', {
    code: status,
    message: messages[status] || 'Something went wrong.'
  });
});

module.exports = app;
