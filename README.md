# MindGuard — Explainable, Personalised and Secure Mental-Health Screening for Students (Node.js)

MindGuard is a privacy-first, explainable web application for student mental-health reflection, longitudinal tracking, and evidence-based non-clinical self-care tools. Built entirely with **Node.js, Express 5, Nunjucks, and SQLite (`better-sqlite3`)** with zero Python or C++ runtime dependencies.

It adapts the text-classification framing of:
> S. Zhou and M. Mohd, "Mental Health Safety and Depression Detection in Social Media Text Data: A Classification Approach Based on a Deep Learning Model," *IEEE Access*, vol. 13, pp. 63284–63297, 2025 ([doi:10.1109/ACCESS.2025.3559170](https://doi.org/10.1109/ACCESS.2025.3559170)).

---

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Seed demonstration account (optional)
# Creates demo@mindguard.local / DemoPass2026 with 11 longitudinal check-ins
node mindguard-cli.js seed-demo

# 3. Launch the server (http://127.0.0.1:8000)
npm start

# 4. Run full automated test suite (34 tests via native node:test)
npm test

# 5. Other management CLI commands
node mindguard-cli.js create-admin you@example.com      # muted password prompt + audit log
node mindguard-cli.js train                             # retrain & HMAC-sign ML model
node mindguard-cli.js migrate [--backup-dir <path>]     # backup & migrate SQLite DB to v1
```

On first start, MindGuard initializes SQLite (`data/mindguard.db`, WAL mode, `user_version: 1`) and loads or trains `data/risk_model.json` with a domain-separated HMAC-SHA256 signature (`data/risk_model.sig`). For production, supply `MINDGUARD_SECRET_KEY` and `MINDGUARD_FIELD_KEY` via environment variables (never commit `data/.secret_key` or `data/.field_key`).

---

## Features

| Area | What It Does | Key Files |
|---|---|---|
| **NLP + ML Risk Estimate** | Pure-JS TF-IDF (1–2 n-grams) + Logistic Regression trained on a balanced 960-row synthetic seed corpus (`480`/`480`, `1186` features), returning a neutral prior (`0.5`) for empty/emoji/non-English/OOV text. Fused with mood, stress, sleep, and emotion lexicon shares. | `src/ml/text-risk-classifier.js`<br>`src/ml/training-dataset.js`<br>`src/ml/emotion-lexicon.js`<br>`src/services/risk-fusion.service.js` |
| **Explainable AI (XAI)** | Exact per-term log-odds attribution, phrase-level risk/protective token highlighting (`dir: 'risk'` / `'protect'`), additive score breakdown, and interactive "What If" sensitivity sliders. | `src/ml/text-risk-classifier.js`<br>`views/checkin-analysis-result.view.html` |
| **Personalised Coping Steps** | 15 evidence-backed activities matched by dominant emotion, shares, stress, sleep, and keyword-frequency-ranked themes (`budget_plan`, breathing, grounding, outreach, etc.). | `src/services/coping-recommender.service.js`<br>`src/services/analysis-pipeline.service.js` |
| **Longitudinal Dashboard** | Least-squares trend slope, moving average, streak counter, `7D`/`14D`/`30D`/`All` filters, accessible SVG charts with data-table toggle, and printable summary view. | `src/services/trend-analytics.service.js`<br>`public/js/wellbeing-charts.js`<br>`public/css/print-summary.css` |
| **MindBreathe Sanctuary** (`/breathing`) | Canvas breathing pacer (Box 4-4-4-4, 4-7-8, Coherent 5-5), optional Web Audio tone synthesis, and 5-4-3-2-1 sensory grounding checklist. | `views/breathing-sanctuary.view.html`<br>`public/js/client-interactions.js` |
| **Thought Studio** (`/cbt`) | Guided 3-step CBT cognitive restructuring workflow covering 6 cognitive distortions and balanced reframing. | `views/thought-studio.view.html`<br>`public/js/client-interactions.js` |
| **Live Reflection Copilot** (`/checkin`) | Real-time client-side lexical feedback, immediate crisis phrase alert before submit, guided prompts, and distraction-free writing mode. | `views/new-checkin-form.view.html`<br>`public/js/client-interactions.js` |
| **Stealth Privacy Veil** | One-key (`Esc` or header button) neutral decoy screen for privacy in shared study spaces. | `views/app-shell.layout.html`<br>`public/js/client-interactions.js` |
| **Responsive & Accessible UI** | Clean Light / Dark / System theme engine with pre-paint anti-FOUC init, mobile drawer (`#public-menu-toggle`), skip link, landmarks, keyboard focus handling, and verified zero overflow/overlap from **`320px` to `1920px`**. | `public/css/design-tokens.css`<br>`public/css/layout-base.css`<br>`public/css/ui-components.css`<br>`public/css/mindguard-styles.css`<br>`public/js/theme-bootstrap.js` |
| **Security & Privacy** | `scrypt` password hashing, Fernet encryption at rest for emails/notes/JSON fields, CSRF tokens, strict `httpOnly`/`sameSite` cookies, login lockout & rate limits, CSP/HSTS/XFO headers, HMAC-signed ML artifact, ownership-enforced reads, JSON export, atomic cascade account delete, and audit logging. | `src/crypto-security.js`<br>`src/middleware/auth-guard.middleware.js`<br>`src/routes/authentication.routes.js`<br>`src/routes/account.routes.js`<br>`src/routes/admin.routes.js` |

---

## Routes

- **Public:** `/` (landing), `/breathing`, `/cbt`, `/model` (transparency & metrics), `/resources` (helplines), `/privacy`, `/login`, `/register`, `/styleguide` *(returns `404` when `NODE_ENV=production`)*
- **Authenticated (`303` redirect when signed out):** `/dashboard`, `/checkin`, `/checkin/:id`, `/history`, `/account`, `/account/export`, `/account/password`, `/account/delete`, `/logout`
- **Admin (`403` for non-admin):** `/admin`, `/admin/unlock/:id`

---

## Crisis Protocol

Any check-in matching the 13 crisis regex patterns (`src/ml/emotion-lexicon.js`, mirrored client-side in `public/js/client-interactions.js`) forces a **High Risk (`88`)** flag and prominently shows 24/7 support contacts:
- **Tele-MANAS (India, free, 24×7):** `14416` or `1-800-891-4416`
- **KIRAN Mental Health Helpline (India):** `1800-599-0019`
- **Emergency Services (India):** `112`
- **International:** [findahelpline.com](https://findahelpline.com)

---

## Project Structure

Every MindGuard code file uses a unique, descriptive `kebab-case` name so no two files across folders share a basename:

```text
mindguard/
├── mindguard-cli.js                          CLI: seed-demo, create-admin, train, migrate
├── package.json                              Manifest, scripts (start, test), dependencies
├── src/
│   ├── http-server.js                        HTTP listener (127.0.0.1:8000) & graceful shutdown
│   ├── express-app.js                        Express 5 setup, Nunjucks filters, session, headers, routers
│   ├── app-config.js                         Paths, policies, crisis contacts, env/persisted keys
│   ├── sqlite-database.js                    SQLite connection, WAL mode, strict CHECK constraints
│   ├── crypto-security.js                    scrypt, Fernet encryption, CSRF, rate limiter, headers
│   ├── middleware/
│   │   └── auth-guard.middleware.js          Session attachment, guards, ID validation, flashes
│   ├── ml/
│   │   ├── text-risk-classifier.js           TF-IDF (1–2 n-grams), Logistic Regression, XAI, HMAC signing
│   │   ├── training-dataset.js               Balanced 960-row seed corpus & hardened CSV loader
│   │   └── emotion-lexicon.js                Emotions, negation, themes, 13 crisis patterns
│   ├── services/
│   │   ├── analysis-pipeline.service.js      Orchestrates ML, lexicon, fusion, and suggestions
│   │   ├── checkin-records.service.js        Encrypted check-in CRUD & audit logging
│   │   ├── coping-recommender.service.js     15 activities with rank-weighted theme tie-breaking
│   │   ├── demo-seed.service.js              11-entry longitudinal demo account seeder
│   │   ├── risk-fusion.service.js            Clamped multi-modal score fusion [0, 100]
│   │   └── trend-analytics.service.js        Least-squares trend, moving average, streaks
│   └── routes/
│       ├── account.routes.js                 Settings, JSON export, password change, delete
│       ├── admin.routes.js                   Aggregate ops dashboard & account unlock
│       ├── authentication.routes.js          Sign in, register, lockout, logout
│       ├── checkin.routes.js                 Dashboard, check-in form/result, history, delete
│       └── public-pages.routes.js            Landing, breathing, CBT, model, resources, privacy, styleguide
├── public/
│   ├── css/
│   │   ├── design-tokens.css                 Semantic colors, spacing, typography, dark theme, reduced motion
│   │   ├── layout-base.css                   App shell, sidebar, responsive headers (320px–1920px)
│   │   ├── ui-components.css                 Cards, forms, buttons, tables, modals, badges
│   │   ├── mindguard-styles.css              Stylesheet entrypoint (@import) & feature styles
│   │   └── print-summary.css                 Print-formatted consultation summary
│   ├── js/
│   │   ├── theme-bootstrap.js                Pre-paint Light / Dark / System theme initializer
│   │   ├── client-interactions.js            Theme toggle, copilot, breathing, CBT, stealth veil, drawer
│   │   └── wellbeing-charts.js               Dependency-free SVG charts & table toggle
│   └── images/
│       └── mindguard-brand-logo.png          Application logo
├── views/
│   ├── app-shell.layout.html                 Shared workstation & public layout shell
│   ├── _ui-icons.partial.html                Inline SVG icon macros
│   ├── _form-macros.partial.html             CSRF & form helper macros
│   ├── landing-home.view.html                Public landing page & interactive simulator
│   ├── sign-in.view.html                     Sign-in page
│   ├── create-account.view.html              Registration & consent page
│   ├── wellbeing-dashboard.view.html         Dashboard KPIs, trend charts & filters
│   ├── new-checkin-form.view.html            Check-in composer & reflection copilot
│   ├── checkin-analysis-result.view.html     Score, phrase highlights, XAI & suggestions
│   ├── checkin-history.view.html             Past check-ins list
│   ├── breathing-sanctuary.view.html         Guided breathing & grounding tool
│   ├── thought-studio.view.html              CBT cognitive restructuring studio
│   ├── model-transparency.view.html          Model metadata, weights & metrics
│   ├── crisis-helplines.view.html            24/7 crisis support directory
│   ├── privacy-policy.view.html              Privacy & encryption documentation
│   ├── account-settings.view.html            Export, password update, delete account
│   ├── admin-operations.view.html            Operator overview & unlock controls
│   ├── design-styleguide.view.html           Dev-only UI styleguide (404 in prod)
│   └── error-status.view.html                403 / 404 / 429 / 500 error page
├── test/
│   └── mindguard-integration.test.js         34 unit, security, DB, ML & HTTP integration tests
└── data/                                     Local SQLite DB, keys & signed ML artifact (gitignored)
```

---

## Testing & Verification Status

- **Automated suite (`npm test`):** `34/34` passing (`0` failed, `0` skipped) via native `node:test`.
- **Coverage:** `92.15%` line · `82.99%` branch · `94.39%` function *(pre-rename snapshot prior to the 20-row seed corpus balance update)*.
- **Security audit (`npm audit`):** `0` known vulnerabilities across `83` production dependencies.
- **Browser verification:** Headless Chrome (`320px–1920px`, 19 viewports + E2E flow) and Microsoft Edge (`320px`, `1280px`) passing with `0` overflows, `0` header overlaps, and `0` console/page/asset errors.

---

## Limitations & Production Notes

- **Synthetic Training Data:** Metrics on `/model` evaluate a synthetic English seed corpus (`960` rows) and are **not** clinical accuracy or directly comparable to Zhou & Mohd (2025). Supply a real labeled CSV (`text,label`) via `MINDGUARD_DATASET` and run `node mindguard-cli.js train` before real-world screening.
- **Screening Aid, Not Diagnosis:** Scores and thresholds support self-reflection and early help-seeking only.
- **Language Scope:** Trained on English text; non-English/emoji/OOV inputs safely return a neutral prior (`0.5`) rather than inflating risk.
- **Production Deployment Checklist:** Run with `NODE_ENV=production` and `MINDGUARD_COOKIE_SECURE=1` behind HTTPS + gzip/brotli, supply `MINDGUARD_SECRET_KEY` and `MINDGUARD_FIELD_KEY` via environment variables, and lock down `data/` filesystem permissions.
