/**
 * Automated test suite for MindGuard (Node.js).
 * Ported from tests/test_app.py to native node:test and node:assert.
 */
const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');

// Set isolated test database before importing app/db
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mg_test_'));
process.env.MINDGUARD_DB = path.join(tmpDir, 'test.db');

const app = require('../src/express-app');
const db = require('../src/sqlite-database');
const security = require('../src/crypto-security');
const risk = require('../src/services/risk-fusion.service');
const analytics = require('../src/services/trend-analytics.service');
const lexicon = require('../src/ml/emotion-lexicon');
const { seedDemo, DEMO_EMAIL, DEMO_PASSWORD } = require('../src/services/demo-seed.service');
const classifier = require('../src/ml/text-risk-classifier');
const config = require('../src/app-config');

const LONG = 'I have been feeling really tired and stressed about exams this week, but I am trying to cope.';

let server;
let baseUrl;

function createClient() {
  const cookies = new Map();

  function cookieHeader() {
    return Array.from(cookies.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
  }

  function storeCookies(res) {
    let setCookies = [];
    if (typeof res.headers.getSetCookie === 'function') {
      setCookies = res.headers.getSetCookie();
    } else {
      const raw = res.headers.get('set-cookie');
      if (raw) setCookies = [raw];
    }

    for (const sc of setCookies) {
      const parts = sc.split(';');
      const [nameVal] = parts;
      const eqIdx = nameVal.indexOf('=');
      if (eqIdx !== -1) {
        const name = nameVal.substring(0, eqIdx).trim();
        const val = nameVal.substring(eqIdx + 1).trim();
        if (val === '' || sc.toLowerCase().includes('expires=thu, 01 jan 1970')) {
          cookies.delete(name);
        } else {
          cookies.set(name, val);
        }
      }
    }
  }

  return {
    cookies,
    clearCookies() {
      cookies.clear();
    },
    async get(urlPath, opts = {}) {
      const headers = { ...(opts.headers || {}) };
      const ck = cookieHeader();
      if (ck) headers['cookie'] = ck;
      const res = await fetch(`${baseUrl}${urlPath}`, {
        method: 'GET',
        headers,
        redirect: opts.redirect || 'manual'
      });
      storeCookies(res);
      const text = await res.text();
      return {
        status: res.status,
        headers: res.headers,
        text,
        location: res.headers.get('location')
      };
    },
    async post(urlPath, body = {}, opts = {}) {
      const headers = { ...(opts.headers || {}) };
      const ck = cookieHeader();
      if (ck) headers['cookie'] = ck;

      let reqBody;
      if (typeof body === 'string') {
        reqBody = body;
      } else {
        const params = new URLSearchParams();
        for (const [k, v] of Object.entries(body)) {
          if (v !== undefined && v !== null) params.append(k, String(v));
        }
        reqBody = params.toString();
        headers['content-type'] = 'application/x-www-form-urlencoded';
      }

      const res = await fetch(`${baseUrl}${urlPath}`, {
        method: 'POST',
        headers,
        body: reqBody,
        redirect: opts.redirect || 'manual'
      });
      storeCookies(res);
      const text = await res.text();
      return {
        status: res.status,
        headers: res.headers,
        text,
        location: res.headers.get('location')
      };
    },
    async token(path = '/login') {
      const res = await this.get(path);
      const match = res.text.match(/name="csrf_token" value="([^"]+)"/);
      return match ? match[1] : '';
    },
    async register(email = 'a@example.com', name = 'Asha', pw = 'Strong-Pass1') {
      const t = await this.token('/register');
      return await this.post('/register', {
        csrf_token: t,
        display_name: name,
        email,
        password: pw,
        confirm: pw,
        consent: 'yes'
      });
    },
    async login(email, pw) {
      const t = await this.token('/login');
      return await this.post('/login', {
        csrf_token: t,
        email,
        password: pw
      });
    },
    async submit(text, mood = 3, stress = '3', sleep = '6') {
      const t = await this.token('/checkin');
      return await this.post('/checkin', {
        csrf_token: t,
        text,
        mood: String(mood),
        stress,
        sleep_hours: sleep
      });
    }
  };
}

describe('MindGuard Node.js Application Suite', () => {
  before(() => {
    return new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
      server.keepAliveTimeout = 60000;
      server.headersTimeout = 61000;
    });
  });

  after(() => {
    return new Promise((resolve) => {
      server.close(() => {
        try {
          db.close();
          fs.rmSync(tmpDir, { recursive: true, force: true });
        } catch (e) {}
        resolve();
      });
    });
  });

  beforeEach(() => {
    security.resetRateLimits();
  });

  // ----------------------------------------------------------------- auth
  test('test_register_and_policy', async () => {
    const client = createClient();
    const t = await client.token('/register');
    const weak = await client.post('/register', {
      csrf_token: t,
      display_name: 'x',
      email: 'weak@example.com',
      password: 'abc',
      confirm: 'abc',
      consent: 'yes'
    });
    assert.strictEqual(weak.status, 400);
    assert.ok(weak.text.includes('at least 10'));

    const r = await client.register('reg@example.com');
    assert.strictEqual(r.status, 303);
    assert.strictEqual(r.location, '/checkin');
  });

  test('test_csrf_required', async () => {
    const client = createClient();
    const r = await client.post('/login', { email: 'a@example.com', password: 'x' });
    assert.strictEqual(r.status, 403);
  });

  test('test_lockout_after_failures', async () => {
    const client = createClient();
    await client.register('lock@example.com');
    const logoutToken = await client.token('/checkin');
    await client.post('/logout', { csrf_token: logoutToken });

    for (let i = 0; i < 5; i++) {
      const r = await client.login('lock@example.com', 'Wrong-pass-1');
      assert.strictEqual(r.status, 400);
    }
    const r = await client.login('lock@example.com', 'Strong-Pass1'); // correct password but locked
    assert.strictEqual(r.status, 429);
  });

  test('test_login_ok_and_generic_error', async () => {
    const client = createClient();
    await client.register('ok@example.com');
    client.clearCookies();

    const bad = await client.login('nobody@example.com', 'Whatever-123');
    assert.strictEqual(bad.status, 400);
    assert.ok(bad.text.includes('do not match'));

    const good = await client.login('ok@example.com', 'Strong-Pass1');
    assert.strictEqual(good.status, 303);
  });

  // ------------------------------------------------------- core feature flow
  test('test_checkin_encrypted_and_explained', async () => {
    const client = createClient();
    await client.register('flow@example.com');
    const r = await client.submit(LONG);
    assert.strictEqual(r.status, 303);

    const page = await client.get(r.location);
    assert.strictEqual(page.status, 200);
    assert.ok(page.text.includes('Why this result'));
    assert.ok(page.text.includes('Small steps for today'));

    const raw = db.prepare('SELECT text_enc, explanation_json FROM checkins ORDER BY id DESC LIMIT 1').get();
    assert.ok(!raw.text_enc.includes('exams'));
    assert.ok(raw.text_enc.startsWith('gAAAA')); // Fernet ciphertext
    assert.ok(!raw.explanation_json.includes('raises_risk'));
  });

  test('test_crisis_wording_forces_high_and_shows_help', async () => {
    const client = createClient();
    await client.register('crisis@example.com');
    const r = await client.submit('I don\'t see a reason to go on, I want to die and I feel so alone.', 1);
    const page = await client.get(r.location);
    assert.ok(page.text.includes('Tele-MANAS'));
    assert.ok(page.text.includes('badge lvl-high'));
  });

  test('test_xss_is_escaped', async () => {
    const client = createClient();
    await client.register('xss@example.com');
    const r = await client.submit('<script>alert(1)</script> I feel stressed about my exams and work.');
    const page = await client.get(r.location);
    assert.ok(!page.text.includes('<script>alert(1)'));
    assert.ok(page.text.includes('&lt;script&gt;'));
  });

  test('test_validation_errors', async () => {
    const client = createClient();
    await client.register('val@example.com');
    const r = await client.submit('short', 3);
    assert.strictEqual(r.status, 400);
    assert.ok(r.text.includes('at least'));
  });

  // ------------------------------------------------------------ access control
  test('test_isolation_between_users', async () => {
    const client = createClient();
    await client.register('owner@example.com');
    const subRes = await client.submit(LONG);
    const cid = subRes.location;

    client.clearCookies();
    await client.register('intruder@example.com');
    const getRes = await client.get(cid);
    assert.strictEqual(getRes.status, 404);

    const t = await client.token('/checkin');
    await client.post(`${cid}/delete`, { csrf_token: t });

    client.clearCookies();
    await client.login('owner@example.com', 'Strong-Pass1');
    const checkRes = await client.get(cid);
    assert.strictEqual(checkRes.status, 200); // intruder could not delete it
  });

  test('test_anonymous_redirected_and_admin_blocked', async () => {
    const client = createClient();
    const r = await client.get('/dashboard');
    assert.strictEqual(r.status, 303);
    assert.strictEqual(r.location, '/login');

    await client.register('plain@example.com');
    const adminRes = await client.get('/admin');
    assert.strictEqual(adminRes.status, 403);

    // Admin access allowed for admin role
    const fp = security.emailFingerprint('admin@example.com');
    db.prepare(`
      INSERT INTO users (display_name, email_fp, email_enc, password_hash, role, failed_logins, consent_at, created_at)
      VALUES ('Admin', ?, ?, ?, 'admin', 0, datetime('now'), datetime('now'))
    `).run(fp, security.encryptText('admin@example.com'), security.hashPassword('Admin-Pass1'));

    const adminClient = createClient();
    await adminClient.login('admin@example.com', 'Admin-Pass1');
    const adminPage = await adminClient.get('/admin');
    assert.strictEqual(adminPage.status, 200);
    assert.ok(adminPage.text.includes('Operations overview'));
  });

  test('test_security_headers', async () => {
    const client = createClient();
    const r = await client.get('/');
    assert.strictEqual(r.headers.get('x-frame-options'), 'DENY');
    assert.ok(r.headers.get('content-security-policy').includes("script-src 'self'"));

    const reg = await client.register('hdr@example.com');
    let setCookieStr = '';
    if (typeof reg.headers.getSetCookie === 'function') {
      setCookieStr = reg.headers.getSetCookie().join('; ').toLowerCase();
    } else {
      setCookieStr = (reg.headers.get('set-cookie') || '').toLowerCase();
    }
    assert.ok(setCookieStr.includes('samesite=strict'));
    assert.ok(setCookieStr.includes('httponly'));
  });

  // ------------------------------------------------------- data rights + UI
  test('test_export_and_delete_account', async () => {
    const client = createClient();
    await client.register('gone@example.com');
    await client.submit(LONG);

    const exp = await client.get('/account/export');
    const data = JSON.parse(exp.text);
    assert.strictEqual(data.email, 'gone@example.com');
    assert.strictEqual(data.check_ins[0].text, LONG);

    const t = await client.token('/account');
    const bad = await client.post('/account/delete', { csrf_token: t, password: 'nope-Nope1' });
    assert.strictEqual(bad.status, 400);

    const ok = await client.post('/account/delete', { csrf_token: t, password: 'Strong-Pass1' });
    assert.strictEqual(ok.status, 303);

    client.clearCookies();
    const relogin = await client.login('gone@example.com', 'Strong-Pass1');
    assert.strictEqual(relogin.status, 400); // account is gone

    const orphaned = db.prepare('SELECT count(*) as count FROM checkins WHERE user_id NOT IN (SELECT id FROM users)').get();
    assert.strictEqual(orphaned.count, 0);
  });

  test('test_dashboard_with_demo_data', async () => {
    const client = createClient();
    seedDemo();

    const logRes = await client.login(DEMO_EMAIL, DEMO_PASSWORD);
    assert.strictEqual(logRes.status, 303);

    const page = await client.get('/dashboard');
    assert.ok(page.text.includes('id="dash-data"'));
    assert.ok(page.text.includes('Observed progress'));

    const hist = await client.get('/history');
    assert.strictEqual(hist.status, 200);

    const mod = await client.get('/model');
    assert.strictEqual(mod.status, 200);
    assert.ok(mod.text.includes('Demonstration data'));
  });

  // ---------------------------------------------------------------- units
  test('test_risk_fusion_and_levels', () => {
    const low = risk.fuse(0.05, 5, 1, 8, 0.0, false);
    const high = risk.fuse(0.95, 1, 5, 3, 1.0, false);
    assert.strictEqual(low.level, 'low');
    assert.strictEqual(high.level, 'high');
    assert.ok(low.score < high.score);

    assert.strictEqual(risk.fuse(0.0, 5, null, null, 0.0, true).level, 'high'); // crisis override
    const score = risk.fuse(0.5, 3, null, null, 0.2, false).score;
    assert.ok(score >= 0 && score <= 100);
  });

  test('test_trend_direction', () => {
    assert.strictEqual(analytics.trend([20, 30, 40, 55, 65, 80]).direction, 'worsening');
    assert.strictEqual(analytics.trend([80, 70, 55, 45, 30, 20]).direction, 'improving');
    assert.strictEqual(analytics.trend([40, 41, 39, 40, 42, 40]).direction, 'steady');
    assert.strictEqual(analytics.trend([40]).direction, 'not enough data');
  });

  test('test_lexicon_negation_and_crisis', () => {
    assert.ok(lexicon.emotionProfile('I am not happy at all').shares.sadness > 0);
    assert.ok(lexicon.crisisSignal('sometimes I want to kill myself'));
    assert.ok(!lexicon.crisisSignal('this exam is killing my schedule'));
  });

  test('test_advanced_ui_and_routes', async () => {
    const client = createClient();
    const rBreath = await client.get('/breathing');
    assert.strictEqual(rBreath.status, 200);
    assert.ok(rBreath.text.includes('MindBreathe Sanctuary'));
    assert.ok(rBreath.text.includes('breathing-sphere-canvas'));

    const rCbt = await client.get('/cbt');
    assert.strictEqual(rCbt.status, 200);
    assert.ok(rCbt.text.includes('Thought Challenger Studio'));
    assert.ok(rCbt.text.includes('Catastrophizing'));

    // Verify static assets
    const rApp = await client.get('/static/js/client-interactions.js');
    assert.strictEqual(rApp.status, 200);

    const rCharts = await client.get('/static/js/wellbeing-charts.js');
    assert.strictEqual(rCharts.status, 200);

    const rThemeInit = await client.get('/static/js/theme-bootstrap.js');
    assert.strictEqual(rThemeInit.status, 200);
  });

  test('test_account_password_change', async () => {
    const client = createClient();
    await client.register('pwd@example.com', 'PwdUser', 'Strong-Pass1');

    const badCur = await client.post('/account/password', {
      csrf_token: await client.token('/account'),
      current: 'Wrong-Pass1',
      new: 'NewStrong-Pass2',
      confirm: 'NewStrong-Pass2'
    });
    assert.strictEqual(badCur.status, 400);
    assert.ok(badCur.text.includes('Current password is incorrect.'));

    const mismatch = await client.post('/account/password', {
      csrf_token: await client.token('/account'),
      current: 'Strong-Pass1',
      new: 'NewStrong-Pass2',
      confirm: 'Mismatch-Pass2'
    });
    assert.strictEqual(mismatch.status, 400);

    const ok = await client.post('/account/password', {
      csrf_token: await client.token('/account'),
      current: 'Strong-Pass1',
      new: 'NewStrong-Pass2',
      confirm: 'NewStrong-Pass2'
    });
    assert.strictEqual(ok.status, 303);
    assert.strictEqual(ok.location, '/account');

    await client.post('/logout', { csrf_token: await client.token('/account') });
    client.clearCookies();

    const oldLogin = await client.login('pwd@example.com', 'Strong-Pass1');
    assert.strictEqual(oldLogin.status, 400);

    const newLogin = await client.login('pwd@example.com', 'NewStrong-Pass2');
    assert.strictEqual(newLogin.status, 303);
  });

  test('test_admin_dashboard_and_unlock', async () => {
    const stuClient = createClient();
    await stuClient.register('locked@example.com', 'LockedStu', 'Strong-Pass1');
    await stuClient.post('/logout', { csrf_token: await stuClient.token('/checkin') });
    stuClient.clearCookies();

    for (let i = 0; i < 5; i++) {
      await stuClient.login('locked@example.com', 'Wrong-Pass1');
    }
    const lockedLogin = await stuClient.login('locked@example.com', 'Strong-Pass1');
    assert.strictEqual(lockedLogin.status, 429);

    const lockedRow = db.prepare('SELECT id FROM users WHERE email_fp = ?')
      .get(security.emailFingerprint('locked@example.com'));

    const nonAdmin = createClient();
    await nonAdmin.register('regular@example.com', 'Regular', 'Strong-Pass1');
    const forbiddenUnlock = await nonAdmin.post(`/admin/unlock/${lockedRow.id}`, {
      csrf_token: await nonAdmin.token('/dashboard')
    });
    assert.strictEqual(forbiddenUnlock.status, 403);

    const adminClient = createClient();
    await adminClient.register('op@example.com', 'Operator', 'Strong-Pass1');
    db.prepare("UPDATE users SET role = 'admin' WHERE email_fp = ?")
      .run(security.emailFingerprint('op@example.com'));

    const adminPage = await adminClient.get('/admin');
    assert.strictEqual(adminPage.status, 200);
    assert.ok(adminPage.text.includes('login_failed'));
    assert.ok(!adminPage.text.includes('%S'));
    assert.ok(adminPage.text.includes(`/admin/unlock/${lockedRow.id}`));

    const unlockRes = await adminClient.post(`/admin/unlock/${lockedRow.id}`, {
      csrf_token: await adminClient.token('/admin')
    });
    assert.strictEqual(unlockRes.status, 303);

    const unlockedLogin = await stuClient.login('locked@example.com', 'Strong-Pass1');
    assert.strictEqual(unlockedLogin.status, 303);
  });

  test('test_expired_lockout_resets_attempts', async () => {
    const c = createClient();
    await c.register('expire@example.com', 'ExpireUser', 'Strong-Pass1');
    await c.post('/logout', { csrf_token: await c.token('/checkin') });
    c.clearCookies();

    for (let i = 0; i < 5; i++) {
      await c.login('expire@example.com', 'Wrong-Pass1');
    }
    const pastIso = new Date(Date.now() - 60000).toISOString();
    db.prepare('UPDATE users SET locked_until = ? WHERE email_fp = ?')
      .run(pastIso, security.emailFingerprint('expire@example.com'));

    const firstAfter = await c.login('expire@example.com', 'Wrong-Pass1');
    assert.strictEqual(firstAfter.status, 400);
    const secondAfter = await c.login('expire@example.com', 'Wrong-Pass1');
    assert.strictEqual(secondAfter.status, 400);
  });

  test('test_unknown_routes_return_404', async () => {
    const anon = createClient();
    const rAnon = await anon.get('/no-such-route-wave1');
    assert.strictEqual(rAnon.status, 404);

    await anon.register('nf@example.com', 'NotFoundUser', 'Strong-Pass1');
    const rAuth = await anon.get('/no-such-route-wave1');
    assert.strictEqual(rAuth.status, 404);
  });

  test('test_security_helpers_decrypt_json_and_utc_date', () => {
    assert.deepStrictEqual(security.decryptJson(security.encryptText('{"a":1}')), { a: 1 });
    assert.deepStrictEqual(security.decryptJson('invalid-token', { ok: false }), { ok: false });
    assert.deepStrictEqual(security.decryptJson(security.encryptText('{bad json'), { fb: true }), { fb: true });

    const dt = security.parseUtcDate('2026-12-17 11:05:09');
    assert.strictEqual(dt.toISOString(), '2026-12-17T11:05:09.000Z');
    assert.strictEqual(dt.strftime('%d %b %H:%M:%S'), '17 Dec 11:05:09');
  });

  test('test_lexicon_multiword_boundaries_and_negation', () => {
    const negPhrases = lexicon.emotionProfile('I have no energy and see no point');
    assert.ok(negPhrases.shares.fatigue > 0);
    assert.ok(negPhrases.shares.hopelessness > 0);

    const negatedGiveUp = lexicon.emotionProfile('Things are hard but I did not give up');
    assert.strictEqual(negatedGiveUp.shares.hopelessness, 0);

    const negatedLeftOut = lexicon.emotionProfile('I was never left out by my team');
    assert.strictEqual(negatedLeftOut.shares.loneliness, 0);

    const substrNoise = lexicon.emotionProfile('That rock had a cleft out near the edge');
    assert.strictEqual(substrNoise.shares.loneliness, 0);

    const phraseBetter = lexicon.emotionProfile('I fear I will never get better');
    assert.ok(phraseBetter.shares.hopelessness > 0);
    assert.strictEqual(phraseBetter.shares.sadness, 0);
  });

  test('test_classifier_deterministic_metrics_and_signing', () => {
    const m1 = classifier.train(false);
    const m2 = classifier.train(false);
    assert.strictEqual(m1.intercept, m2.intercept);
    assert.deepStrictEqual(m1.coef, m2.coef);
    assert.strictEqual(m1.predictProba(LONG), m2.predictProba(LONG));

    const pHigh = m1.predictProba('I feel hopeless, worthless and empty every day');
    const pLow = m1.predictProba('Had a great workout and feeling happy with friends today');
    assert.ok(pHigh > 0.75, `expected high proba, got ${pHigh}`);
    assert.ok(pLow < 0.25, `expected low proba, got ${pLow}`);

    for (const metricSet of [m1.metrics.holdout, ...Object.values(m1.metrics.comparison)]) {
      for (const k of ['accuracy', 'precision', 'recall', 'f1', 'auc']) {
        assert.strictEqual(typeof metricSet[k], 'number', `missing metric ${k}`);
        assert.ok(metricSet[k] >= 0 && metricSet[k] <= 1, `out-of-range metric ${k}=${metricSet[k]}`);
      }
    }
    assert.ok(m1.metrics.comparison['Logistic Regression (deployed)']);
    assert.ok(m1.metrics.comparison['Multinomial Naive Bayes']);
    assert.ok(m1.metrics.holdout.f1 >= 0.85);
    assert.ok(m1.metrics.holdout.auc >= 0.90);
    assert.strictEqual(typeof m1.metrics.cv_f1_mean, 'number');
    assert.strictEqual(typeof m1.metrics.cv_f1_std, 'number');
    assert.strictEqual(m1.meta.n_train + m1.meta.n_test, 960);

    const origModelPath = config.MODEL_PATH;
    const tmpModelPath = path.join(tmpDir, 'test_risk_model.json');
    const tmpSigPath = path.join(tmpDir, 'test_risk_model.sig');
    config.MODEL_PATH = tmpModelPath;
    try {
      classifier.train(true);
      assert.ok(fs.existsSync(tmpModelPath));
      assert.ok(fs.existsSync(tmpSigPath));
      assert.strictEqual(classifier.verifyModelSignature(tmpModelPath), true);

      const blob = JSON.parse(fs.readFileSync(tmpModelPath, 'utf8'));
      blob.intercept = 99.0;
      fs.writeFileSync(tmpModelPath, JSON.stringify(blob));
      assert.strictEqual(classifier.verifyModelSignature(tmpModelPath), false);

      const reloaded = classifier.loadOrTrain();
      assert.strictEqual(classifier.verifyModelSignature(tmpModelPath), true);
      assert.notStrictEqual(reloaded.intercept, 99.0);
    } finally {
      config.MODEL_PATH = origModelPath;
    }
  });

  test('test_nonstring_body_and_hsts_header', () => {
    assert.strictEqual(security.asStr('ok'), 'ok');
    assert.strictEqual(security.asStr(123), '');
    assert.strictEqual(security.asStr({ a: 1 }), '');
    assert.strictEqual(security.asStr(['x']), '');

    const pv1 = security.passwordVersion('hash-one');
    const pv2 = security.passwordVersion('hash-two');
    assert.strictEqual(pv1.length, 16);
    assert.notStrictEqual(pv1, pv2);
    assert.strictEqual(security.passwordVersion(''), '');

    const origSecure = config.COOKIE_SECURE;
    try {
      const makeRes = () => {
        const hdrs = {};
        return { hdrs, setHeader(k, v) { hdrs[k] = v; } };
      };
      config.COOKIE_SECURE = false;
      const rOff = makeRes();
      security.securityHeadersMiddleware({ path: '/' }, rOff, () => {});
      assert.strictEqual(rOff.hdrs['Strict-Transport-Security'], undefined);

      config.COOKIE_SECURE = true;
      const rOn = makeRes();
      security.securityHeadersMiddleware({ path: '/' }, rOn, () => {});
      assert.ok(rOn.hdrs['Strict-Transport-Security']);
    } finally {
      config.COOKIE_SECURE = origSecure;
    }
  });

  test('test_session_invalidation_json_guard_and_same_second_tiebreaker', async () => {
    const client = createClient();
    await client.register('sessguard@example.com', 'SessUser', 'Strong-Pass1');
    const oldCookies = new Map(client.cookies);

    const pwRes = await client.post('/account/password', {
      csrf_token: await client.token('/account'),
      current: 'Strong-Pass1',
      new: 'Strong-Pass2',
      confirm: 'Strong-Pass2'
    });
    assert.strictEqual(pwRes.status, 303);

    const activeAcc = await client.get('/account');
    assert.strictEqual(activeAcc.status, 200);

    const staleClient = createClient();
    for (const [k, v] of oldCookies.entries()) staleClient.cookies.set(k, v);
    const staleAcc = await staleClient.get('/account');
    assert.strictEqual(staleAcc.status, 303);
    assert.strictEqual(staleAcc.location, '/login');

    const anon = createClient();
    const csrf = await anon.token('/login');
    const badJsonLogin = await anon.post(
      '/login',
      JSON.stringify({ csrf_token: csrf, email: { bad: 1 }, password: 123 }),
      { headers: { 'content-type': 'application/json' } }
    );
    assert.strictEqual(badJsonLogin.status, 400);

    const ckCsrf = await client.token('/checkin');
    const badJsonCk = await client.post(
      '/checkin',
      JSON.stringify({ csrf_token: ckCsrf, text: ['not', 'string'], mood: 3 }),
      { headers: { 'content-type': 'application/json' } }
    );
    assert.strictEqual(badJsonCk.status, 400);

    const { saveCheckin } = require('../src/services/checkin-records.service');
    const u = db.prepare('SELECT * FROM users WHERE email_fp = ?')
      .get(security.emailFingerprint('sessguard@example.com'));
    const sameTs = '2026-12-20 10:00:00';
    saveCheckin(u, 'Had a great workout and felt happy and calm today.', 5, 1, 8, sameTs);
    const c2 = saveCheckin(u, 'Feeling hopeless, tired, and stressed about deadlines today.', 1, 5, 4, sameTs);
    const detailRes = await client.get(`/checkin/${c2.id}`);
    assert.strictEqual(detailRes.status, 200);
    assert.ok(!detailRes.text.includes('This is your first check-in'));
  });

  test('test_stage1_db_checks_busy_timeout_and_index_cleanup', () => {
    assert.ok(db.pragma('busy_timeout', { simple: true }) >= 5000);
    const userIdx = db.pragma('index_list(users)').map(i => i.name);
    assert.ok(!userIdx.includes('idx_users_email_fp'), 'redundant idx_users_email_fp should be removed');

    assert.throws(() => {
      db.prepare(`
        INSERT INTO users (display_name, email_fp, email_enc, password_hash, role, failed_logins)
        VALUES ('BadRole', 'fp_bad_role', 'e', 'h', 'superadmin', 0)
      `).run();
    }, /CHECK constraint failed/);

    assert.throws(() => {
      db.prepare(`
        INSERT INTO users (display_name, email_fp, email_enc, password_hash, role, failed_logins)
        VALUES ('BadFail', 'fp_bad_fail', 'e', 'h', 'student', -1)
      `).run();
    }, /CHECK constraint failed/);

    const u = db.prepare('SELECT id FROM users LIMIT 1').get();
    assert.ok(u);
    assert.throws(() => {
      db.prepare(`
        INSERT INTO checkins (user_id, text_enc, mood, sleep_hours, stress, ml_probability, risk_score, risk_level, crisis_flag)
        VALUES (?, 'enc', 3.5, 7, 2, 0.2, 20, 'low', 0)
      `).run(u.id);
    }, /CHECK constraint failed/);
    assert.throws(() => {
      db.prepare(`
        INSERT INTO checkins (user_id, text_enc, mood, sleep_hours, stress, ml_probability, risk_score, risk_level, crisis_flag)
        VALUES (?, 'enc', 3, 7, 0, 0.2, 20, 'low', 0)
      `).run(u.id);
    }, /CHECK constraint failed/);
    assert.throws(() => {
      db.prepare(`
        INSERT INTO checkins (user_id, text_enc, mood, sleep_hours, stress, ml_probability, risk_score, risk_level, crisis_flag)
        VALUES (?, 'enc', 3, 7, 2, 0.2, 20, 'extreme', 0)
      `).run(u.id);
    }, /CHECK constraint failed/);
    assert.throws(() => {
      db.prepare(`
        INSERT INTO checkins (user_id, text_enc, mood, sleep_hours, stress, ml_probability, risk_score, risk_level, crisis_flag)
        VALUES (?, 'enc', 3, 7, 2, 0.2, 20, 'low', 2)
      `).run(u.id);
    }, /CHECK constraint failed/);
  });

  test('test_stage1_locked_until_format_id_validation_and_atomic_delete', async () => {
    const client = createClient();
    await client.register('stage1@example.com', 'StageOne', 'Strong-Pass1');

    // Check locked_until uses SQLite UTC format (no T or Z)
    for (let i = 0; i < config.LOGIN_MAX_ATTEMPTS; i++) {
      const bad = createClient();
      await bad.post('/login', {
        csrf_token: await bad.token('/login'),
        email: 'stage1@example.com',
        password: 'WrongPassword1'
      });
    }
    const lockedUser = db.prepare('SELECT locked_until FROM users WHERE email_fp = ?')
      .get(security.emailFingerprint('stage1@example.com'));
    assert.match(lockedUser.locked_until, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);

    // Reset lock so client session tests proceed cleanly
    db.prepare('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE email_fp = ?')
      .run(security.emailFingerprint('stage1@example.com'));

    // Create a check-in and test strict :id validation
    const createRes = await client.post('/checkin', {
      csrf_token: await client.token('/checkin'),
      text: LONG,
      mood: '3',
      stress: '3',
      sleep_hours: '7'
    });
    assert.strictEqual(createRes.status, 303);
    const ckId = parseInt(createRes.location.split('/').pop(), 10);

    for (const badId of [`${ckId}abc`, '0', '99999999999999999999']) {
      const r = await client.get(`/checkin/${badId}`);
      assert.strictEqual(r.status, 404, `expected 404 for /checkin/${badId}`);
    }

    // Trailing garbage ID must NOT delete check-in ckId
    const badDel = await client.post(`/checkin/${ckId}abc/delete`, {
      csrf_token: await client.token('/history')
    });
    assert.strictEqual(badDel.status, 303);
    assert.ok(db.prepare('SELECT id FROM checkins WHERE id = ?').get(ckId));

    // History view works cleanly with narrowed projection
    const hist = await client.get('/history');
    assert.strictEqual(hist.status, 200);
    assert.ok(hist.text.includes(`/checkin/${ckId}`));

    // Double delete emits only 1 checkin_deleted audit log for this user
    const u = db.prepare('SELECT id FROM users WHERE email_fp = ?')
      .get(security.emailFingerprint('stage1@example.com'));
    const delBefore = db.prepare("SELECT COUNT(*) AS c FROM audit_log WHERE event = 'checkin_deleted' AND user_id = ?").get(u.id).c;
    await client.post(`/checkin/${ckId}/delete`, { csrf_token: await client.token('/history') });
    await client.post(`/checkin/${ckId}/delete`, { csrf_token: await client.token('/history') });
    const delAfter = db.prepare("SELECT COUNT(*) AS c FROM audit_log WHERE event = 'checkin_deleted' AND user_id = ?").get(u.id).c;
    assert.strictEqual(delAfter - delBefore, 1);

    // parsePositiveId edge checks
    const { parsePositiveId } = require('../src/middleware/auth-guard.middleware');
    assert.strictEqual(parsePositiveId('12'), 12);
    assert.strictEqual(parsePositiveId('12abc'), null);
    assert.strictEqual(parsePositiveId('0'), null);
    assert.strictEqual(parsePositiveId('-5'), null);
    assert.strictEqual(parsePositiveId('99999999999999999999'), null);

    // saveCheckin rejects stress = 0 instead of coercing to NULL (explicit null/undefined check)
    const { saveCheckin } = require('../src/services/checkin-records.service');
    assert.throws(() => saveCheckin(u, LONG, 3, 0, 7), /CHECK constraint failed/);
  });

  test('test_stage1_register_unique_constraint_returns_400', async () => {
    const a = createClient();
    const b = createClient();
    const csrfA = await a.token('/register');
    const csrfB = await b.token('/register');

    const r1 = await a.post('/register', {
      csrf_token: csrfA,
      display_name: 'DupOne',
      email: 'dup_stage1@example.com',
      password: 'Strong-Pass1',
      confirm: 'Strong-Pass1',
      consent: 'yes'
    });
    assert.strictEqual(r1.status, 303);

    const r2 = await b.post('/register', {
      csrf_token: csrfB,
      display_name: 'DupTwo',
      email: 'dup_stage1@example.com',
      password: 'Strong-Pass1',
      confirm: 'Strong-Pass1',
      consent: 'yes'
    });
    assert.strictEqual(r2.status, 400);
    assert.ok(r2.text.includes('already exists'));
  });

  test('test_stage2_migration_v1_legacy_fixture', () => {
    const Database = require('better-sqlite3');
    const { migrateToV1 } = require('../mindguard-cli');
    const migTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mg_mig_'));
    const migDbPath = path.join(migTmp, 'legacy.db');
    const badDbPath = path.join(migTmp, 'dirty.db');
    let mdb;
    let bdb;

    try {
      // 1. Legacy schema with REORDERED columns, NO ACTION FK, no DEFAULTs, duplicate ix_* indexes, no AUTOINCREMENT
      mdb = new Database(migDbPath);
      mdb.pragma('journal_mode = WAL');
      mdb.pragma('foreign_keys = ON');
      mdb.exec(`
        CREATE TABLE users (
          created_at DATETIME NOT NULL,
          id INTEGER NOT NULL,
          email_enc TEXT NOT NULL,
          display_name VARCHAR(80) NOT NULL,
          email_fp VARCHAR(64) NOT NULL,
          password_hash VARCHAR(300) NOT NULL,
          role VARCHAR(10) NOT NULL,
          failed_logins INTEGER NOT NULL,
          locked_until DATETIME,
          consent_at DATETIME,
          PRIMARY KEY (id)
        );
        CREATE UNIQUE INDEX ix_users_email_fp ON users(email_fp);
        CREATE INDEX idx_users_email_fp ON users(email_fp);
        CREATE TABLE checkins (
          id INTEGER NOT NULL,
          mood INTEGER NOT NULL,
          user_id INTEGER NOT NULL,
          created_at DATETIME NOT NULL,
          text_enc TEXT NOT NULL,
          sleep_hours FLOAT,
          stress INTEGER,
          ml_probability FLOAT NOT NULL,
          risk_score FLOAT NOT NULL,
          risk_level VARCHAR(10) NOT NULL,
          crisis_flag BOOLEAN NOT NULL,
          dominant_emotion VARCHAR(20),
          emotions_json TEXT,
          explanation_json TEXT,
          suggestions_json TEXT,
          PRIMARY KEY (id),
          FOREIGN KEY(user_id) REFERENCES users(id)
        );
        CREATE INDEX ix_checkins_user_id ON checkins(user_id);
        CREATE INDEX ix_checkins_created_at ON checkins(created_at);
        CREATE INDEX idx_checkins_user_created ON checkins(user_id, created_at);
        CREATE TABLE audit_log (
          id INTEGER NOT NULL,
          event VARCHAR(40) NOT NULL,
          at DATETIME NOT NULL,
          user_id INTEGER,
          ip VARCHAR(45),
          detail VARCHAR(200),
          PRIMARY KEY (id)
        );
        CREATE INDEX ix_audit_log_at ON audit_log(at);
        CREATE INDEX idx_audit_at ON audit_log(at);
      `);

      const eEnc = security.encryptText('mig@example.com');
      const tEnc = security.encryptText('Encrypted note preserved verbatim');
      const emEnc = security.encryptText(JSON.stringify({ sadness: 0.5 }));
      const exEnc = security.encryptText(JSON.stringify({ terms: [] }));
      const suEnc = security.encryptText(JSON.stringify({ steps: [] }));

      mdb.prepare(`
        INSERT INTO users (id, display_name, email_fp, email_enc, password_hash, role, failed_logins, locked_until, consent_at, created_at)
        VALUES (7, 'LegacyUser', 'fp_mig_7', ?, 'scrypt$16384$8$1$00$00', 'student', 0, '2026-12-20T10:15:30.123Z', '2026-11-01 13:28:12.123456', '2026-11-01 13:28:12.123456')
      `).run(eEnc);
      mdb.prepare(`
        INSERT INTO checkins (id, user_id, created_at, text_enc, mood, sleep_hours, stress, ml_probability, risk_score, risk_level, crisis_flag, dominant_emotion, emotions_json, explanation_json, suggestions_json)
        VALUES (24, 7, '2026-11-01 13:29:00.654321', ?, 3, 6.5, 3, 0.4, 42, 'moderate', 0, 'sadness', ?, ?, ?)
      `).run(tEnc, emEnc, exEnc, suEnc);
      // Orphan audit row for deleted user_id=8 (> MAX surviving users.id=7) + legacy login_ok event
      mdb.prepare(`
        INSERT INTO audit_log (id, at, user_id, event, ip, detail)
        VALUES (15, '2026-11-02 10:00:00.999999', 8, 'login_ok', '127.0.0.1', 'legacy')
      `).run();

      const res1 = migrateToV1(mdb, { decryptText: security.decryptText });
      assert.strictEqual(res1.status, 'migrated');
      assert.strictEqual(mdb.pragma('user_version', { simple: true }), 1);
      assert.strictEqual(mdb.pragma('foreign_keys', { simple: true }), 1);
      assert.deepStrictEqual(mdb.pragma('integrity_check'), [{ integrity_check: 'ok' }]);
      assert.deepStrictEqual(mdb.pragma('foreign_key_check'), []);

      // FK target is users (NOT users_new) with ON DELETE CASCADE; audit_log has NO FK
      const ckFks = mdb.pragma('foreign_key_list(checkins)');
      assert.strictEqual(ckFks.length, 1);
      assert.strictEqual(ckFks[0].table, 'users');
      assert.strictEqual(ckFks[0].on_delete, 'CASCADE');
      assert.strictEqual(mdb.pragma('foreign_key_list(audit_log)').length, 0);

      // Duplicate indexes removed; required indexes present
      assert.deepStrictEqual(mdb.pragma('index_list(users)').map(i => i.name).filter(n => !n.startsWith('sqlite_autoindex_')), []);
      assert.deepStrictEqual(mdb.pragma('index_list(checkins)').map(i => i.name), ['idx_checkins_user_created']);
      assert.deepStrictEqual(mdb.pragma('index_list(audit_log)').map(i => i.name), ['idx_audit_at']);

      // Timestamps: microseconds preserved; T/Z normalized
      const uRow = mdb.prepare('SELECT * FROM users WHERE id = 7').get();
      assert.strictEqual(uRow.created_at, '2026-11-01 13:28:12.123456');
      assert.strictEqual(uRow.locked_until, '2026-12-20 10:15:30.123');
      assert.strictEqual(security.decryptText(uRow.email_enc), 'mig@example.com');

      const cRow = mdb.prepare('SELECT * FROM checkins WHERE id = 24').get();
      assert.strictEqual(cRow.created_at, '2026-11-01 13:29:00.654321');
      assert.strictEqual(security.decryptText(cRow.text_enc), 'Encrypted note preserved verbatim');
      assert.deepStrictEqual(security.decryptJson(cRow.emotions_json, {}), { sadness: 0.5 });

      const aRow = mdb.prepare('SELECT * FROM audit_log WHERE id = 15').get();
      assert.strictEqual(aRow.event, 'login_ok');
      assert.strictEqual(aRow.user_id, 8);
      assert.strictEqual(aRow.at, '2026-11-02 10:00:00.999999');

      // Next inserted user MUST get id = 9 (NOT 8!)
      const nextInfo = mdb.prepare(`
        INSERT INTO users (display_name, email_fp, email_enc, password_hash)
        VALUES ('NewUser', 'fp_new_9', 'enc', 'scrypt$16384$8$1$00$00')
      `).run();
      assert.strictEqual(Number(nextInfo.lastInsertRowid), 9);

      // Idempotent second run is a no-op
      const res2 = migrateToV1(mdb, { decryptText: security.decryptText });
      assert.strictEqual(res2.status, 'already_migrated');

      // Forward-version refusal
      mdb.pragma('user_version = 2');
      assert.throws(() => migrateToV1(mdb, { decryptText: security.decryptText }), /newer than supported v1/);

      // 2. Dirty row failing CHECK rolls back cleanly to user_version = 0 and restores foreign_keys = 1
      bdb = new Database(badDbPath);
      bdb.pragma('foreign_keys = ON');
      bdb.exec(`
        CREATE TABLE users (id INTEGER PRIMARY KEY, display_name TEXT NOT NULL, email_fp TEXT NOT NULL UNIQUE, email_enc TEXT NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL, failed_logins INTEGER NOT NULL, locked_until TEXT, consent_at TEXT, created_at TEXT NOT NULL);
        CREATE TABLE checkins (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, text_enc TEXT NOT NULL, mood INTEGER NOT NULL, sleep_hours REAL, stress INTEGER, ml_probability REAL NOT NULL, risk_score REAL NOT NULL, risk_level TEXT NOT NULL, crisis_flag INTEGER NOT NULL, dominant_emotion TEXT, emotions_json TEXT, explanation_json TEXT, suggestions_json TEXT);
        CREATE TABLE audit_log (id INTEGER PRIMARY KEY, at TEXT NOT NULL, user_id INTEGER, event TEXT NOT NULL, ip TEXT, detail TEXT);
      `);
      bdb.prepare("INSERT INTO users VALUES (1,'Bad','fp','e','h','superadmin',0,NULL,NULL,'2026-11-01 00:00:00')").run();
      assert.throws(() => migrateToV1(bdb, { decryptText: security.decryptText }), /CHECK constraint failed/);
      assert.strictEqual(bdb.pragma('user_version', { simple: true }), 0);
      assert.strictEqual(bdb.pragma('foreign_keys', { simple: true }), 1);
    } finally {
      if (mdb) mdb.close();
      if (bdb) bdb.close();
      fs.rmSync(migTmp, { recursive: true, force: true });
    }
  });

  test('test_stage3_admin_unlock_bad_ids_and_unique_race_catch', async () => {
    // 1. /admin/unlock/0 and /admin/unlock/<id>abc must NOT unlock a locked account
    const victim = createClient();
    await victim.register('victim_s3@example.com', 'VictimS3', 'Strong-Pass1');
    await victim.post('/logout', { csrf_token: await victim.token('/checkin') });
    victim.clearCookies();
    for (let i = 0; i < config.LOGIN_MAX_ATTEMPTS; i++) {
      await victim.login('victim_s3@example.com', 'Wrong-Pass1');
    }
    const vRow = db.prepare('SELECT id, locked_until FROM users WHERE email_fp = ?')
      .get(security.emailFingerprint('victim_s3@example.com'));
    assert.ok(vRow.locked_until);

    const admin = createClient();
    await admin.register('admin_s3@example.com', 'AdminS3', 'Strong-Pass1');
    db.prepare("UPDATE users SET role = 'admin' WHERE email_fp = ?")
      .run(security.emailFingerprint('admin_s3@example.com'));

    for (const badId of ['0', `${vRow.id}abc`, '99999999999999999999']) {
      const r = await admin.post(`/admin/unlock/${badId}`, {
        csrf_token: await admin.token('/admin')
      });
      assert.strictEqual(r.status, 303);
      const afterAdmin = await admin.get('/admin');
      assert.ok(afterAdmin.text.includes('Invalid account ID.'), `expected invalid ID flash for ${badId}`);
    }
    // Victim must still be locked
    const stillLocked = db.prepare('SELECT locked_until FROM users WHERE id = ?').get(vRow.id);
    assert.ok(stillLocked.locked_until);

    // 2. Directly exercise POST /register SQLITE_CONSTRAINT_UNIQUE catch branch (cross-process race simulation)
    const fp = security.emailFingerprint('race_s3@example.com');
    const raceClient = createClient();
    const csrf = await raceClient.token('/register');
    db.exec(`
      CREATE TRIGGER tmp_race_unique
      BEFORE INSERT ON users
      WHEN NEW.email_fp = '${fp}'
      BEGIN
        INSERT INTO users (display_name, email_fp, email_enc, password_hash, role, failed_logins)
        VALUES ('OtherProc', '${fp}', 'e', 'h', 'student', 0);
      END;
    `);
    try {
      const r = await raceClient.post('/register', {
        csrf_token: csrf,
        display_name: 'RaceUser',
        email: 'race_s3@example.com',
        password: 'Strong-Pass1',
        confirm: 'Strong-Pass1',
        consent: 'yes'
      });
      assert.strictEqual(r.status, 400);
      assert.ok(r.text.includes('already exists'));
    } finally {
      db.exec('DROP TRIGGER IF EXISTS tmp_race_unique;');
    }
  });

  test('test_ml_wave_a_fixes', async () => {
    // 1. Risk highlight CSS class matches classifier dir: 'risk' (not 'up')
    const client = createClient();
    await client.register('wavea@example.com', 'WaveA', 'Strong-Pass1');
    const ckRes = await client.post('/checkin', {
      csrf_token: await client.token('/checkin'),
      text: 'I feel empty and alone and I cry every night about exams and stress.',
      mood: '2',
      stress: '4',
      sleep_hours: '5'
    });
    assert.strictEqual(ckRes.status, 303);
    const resultPage = await client.get(ckRes.location);
    assert.strictEqual(resultPage.status, 200);
    assert.ok(resultPage.text.includes('class="phrase-highlight"'), 'risk tokens must render phrase-highlight');

    // 2. Core depression words (empty, cry, alone, down) appear in explain().raises_risk
    const pipeline = require('../src/services/analysis-pipeline.service');
    const ex = pipeline.analyze('I feel empty and alone and down and I cry every night', 2, 4, 5);
    const raised = ex.explanation.raises_risk.map(x => x.term);
    assert.ok(
      raised.some(t => ['empty', 'cry', 'alone', 'down'].some(w => t.split(' ').includes(w))),
      `expected depression terms in raises_risk, got: ${JSON.stringify(raised)}`
    );

    // 3. risk.fuse handles NaN, out-of-range mood, stress=0, and all-NaN safely
    const nanMood = risk.fuse(0.5, NaN, 3, 7, 0.2, false);
    assert.ok(Number.isFinite(nanMood.score), `expected finite score for NaN mood, got ${nanMood.score}`);
    assert.notStrictEqual(nanMood.level, 'high');

    const overMood = risk.fuse(0.0, 10, null, 8, 0.0, false);
    assert.strictEqual(overMood.score, 0);
    assert.strictEqual(overMood.components.mood, 0);

    const zeroStress = risk.fuse(0.5, 3, 0, 7, 0.2, false);
    assert.strictEqual(zeroStress.components.stress, 0, 'stress=0 must be included and clamped to 0, not dropped');

    const allNaN = risk.fuse(NaN, NaN, NaN, NaN, NaN, false);
    assert.strictEqual(allNaN.score, 0);
    assert.strictEqual(allNaN.level, 'low');

    const allNaNCrisis = risk.fuse(NaN, NaN, NaN, NaN, NaN, true);
    assert.strictEqual(allNaNCrisis.score, 88);
    assert.strictEqual(allNaNCrisis.level, 'high');

    const hiClamp = risk.fuse(1.5, -2, 9, -5, 2.0, false);
    assert.strictEqual(hiClamp.score, 100);
    assert.strictEqual(hiClamp.level, 'high');

    // 4. recommender gives specific reasons for all themes & drops unused level/overwhelmed tag
    const recommender = require('../src/services/coping-recommender.service');
    const moneyAct = recommender.pickActivities('neutral', {}, ['money'], 2, 7, 3)[0];
    assert.strictEqual(moneyAct.id, 'budget_plan');
    assert.notStrictEqual(moneyAct.why, 'a gentle general-purpose option');
    assert.ok(moneyAct.why.includes('money'));

    const famAct = recommender.pickActivities('neutral', {}, ['family'], 2, 7, 3)[0];
    assert.ok(famAct.why.includes('family'));

    const grounding = recommender.ACTIVITIES.find(a => a.id === 'grounding');
    assert.ok(!grounding.for.includes('overwhelmed'));

    // 5. lexicon recognizes "cannot sleep" as fatigue
    assert.ok(lexicon.emotionProfile('I cannot sleep at all').shares.fatigue > 0);

    // 6. recommender breaks theme ties by keyword-count rank order (OBS-001)
    const tieRes = pipeline.analyze(
      'Worrying about paying my college fees, rent, loan, and money scholarship deadline.',
      3, 3, 7
    );
    assert.strictEqual(tieRes.suggestions.activities[0].id, 'budget_plan');
  });

  test('test_ml_wave_b_fixes', () => {
    const dataset = require('../src/ml/training-dataset');
    const crypto = require('crypto');

    // 1. Seed corpus uses all contexts/closers and returns group IDs (zero train/test leakage)
    const corpus = dataset.buildSeedCorpus();
    assert.strictEqual(corpus.texts.length, 960);
    assert.strictEqual(corpus.groups.length, 960);
    assert.ok(corpus.texts.some(t => t.includes('even small tasks feel impossible')));
    assert.ok(corpus.texts.some(t => t.includes('nobody understands')));

    // 2. loadCsv handles CRLF, escaped quotes, empty text rows, and rejects non-binary labels
    const csvPath = path.join(tmpDir, 'waveb_probe.csv');
    fs.writeFileSync(
      csvPath,
      'text,label\r\n"hello, ""world""",1\r\n"bad label",2\r\n"neg label",-1\r\n,1\r\n   ,0\r\n"feeling steady today",0\r\n',
      'utf8'
    );
    const parsed = dataset.loadCsv(csvPath);
    assert.deepStrictEqual(parsed.texts, ['hello, "world"', 'feeling steady today']);
    assert.deepStrictEqual(parsed.labels, [1, 0]);

    // 3. train() refuses empty or single-class custom CSV without overwriting existing model
    const origCsv = config.CUSTOM_DATASET;
    const origModelPath = config.MODEL_PATH;
    const tmpModel = path.join(tmpDir, 'waveb_guard_model.json');
    const singleCsv = path.join(tmpDir, 'single_class.csv');
    fs.writeFileSync(singleCsv, 'text,label\n"only one class",0\n"still only zero",0\n', 'utf8');
    config.CUSTOM_DATASET = singleCsv;
    config.MODEL_PATH = tmpModel;
    try {
      assert.throws(() => classifier.train(true), /both classes|at least/i);
      assert.ok(!fs.existsSync(tmpModel));
    } finally {
      config.CUSTOM_DATASET = origCsv;
      config.MODEL_PATH = origModelPath;
    }

    // 4. Domain-separated HMAC rejects bare legacy SECRET_KEY signature without prefix
    const tmpSigModel = path.join(tmpDir, 'waveb_sig_model.json');
    const tmpSigFile = path.join(tmpDir, 'waveb_sig_model.sig');
    config.MODEL_PATH = tmpSigModel;
    try {
      classifier.train(true);
      assert.strictEqual(classifier.verifyModelSignature(tmpSigModel), true);
      const raw = fs.readFileSync(tmpSigModel, 'utf8');
      const bareSig = crypto.createHmac('sha256', String(config.SECRET_KEY)).update(raw, 'utf8').digest('hex');
      fs.writeFileSync(tmpSigFile, bareSig + '\n', 'utf8');
      assert.strictEqual(classifier.verifyModelSignature(tmpSigModel), false, 'bare legacy HMAC must be rejected');
    } finally {
      config.MODEL_PATH = origModelPath;
    }

    // 5. Crisis check still covers "everyone would be better off without me" with 13 unique patterns
    assert.strictEqual(lexicon.crisisSignal('everyone would be better off without me'), true);
  });

  test('test_oov_and_non_english_text_uses_neutral_prior', () => {
    const pipeline = require('../src/services/analysis-pipeline.service');
    const model = classifier.loadOrTrain();
    const oovSamples = [
      '',
      '   ',
      '😀😢😔😞😭💔🙏❤️',
      'आज मुझे बहुत थकान और तनाव हो रहा है',
      'xkqzj plmvr wbtfd'
    ];
    for (const sample of oovSamples) {
      assert.strictEqual(model.predictProba(sample), 0.5, `expected neutral prior for ${JSON.stringify(sample)}`);
      const res = pipeline.analyze(sample, 3, 3, 7);
      assert.strictEqual(res.ml_probability, 0.5);
      assert.strictEqual(res.risk_score, 41.5);
      assert.strictEqual(res.risk_level, 'moderate');
    }
    // Sanity check: in-vocab English inputs still separate cleanly
    assert.ok(model.predictProba('I feel hopeless and cry every night alone.') > 0.85);
    assert.ok(model.predictProba('Had a normal calm day with lunch and classes.') < 0.25);
    assert.ok(model.predictProba('I feel happy and grateful today with my friends.') < 0.35);
  });
});
