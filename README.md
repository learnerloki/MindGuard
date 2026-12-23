<p align="center">
  <img src="public/images/mindguard-brand-logo.png" alt="MindGuard logo" width="72">
</p>

<h1 align="center">MindGuard</h1>

<p align="center">
  Privacy-first, explainable mental-health check-ins and self-care tools for students.<br>
  Built as a single self-contained <strong>Node.js · Express 5 · Nunjucks · SQLite</strong> app — no Python service or external database required.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/runtime-Node.js-339933.svg" alt="Node.js">
  <img src="https://img.shields.io/badge/backend-Express_5-000000.svg" alt="Express 5">
  <img src="https://img.shields.io/badge/database-SQLite-003B57.svg" alt="SQLite">
  <img src="https://img.shields.io/badge/tests-34%2F34_passing-2ea44f.svg" alt="34/34 tests passing">
</p>

---

## Why MindGuard

Most screening demos stop at a black-box score. MindGuard pairs a lightweight, transparent text classifier with plain-language phrase attributions, longitudinal mood tracking, practical coping tools, and strict privacy defaults — in one deployable server.

It adapts the text-classification framing of S. Zhou and M. Mohd (*IEEE Access*, vol. 13, 2025, [doi:10.1109/ACCESS.2025.3559170](https://doi.org/10.1109/ACCESS.2025.3559170)), trading a deep neural net for regularized linear regression so every word's contribution is exact.

---

## Features

- **Explainable Check-Ins (`/checkin`, `/checkin/:id`)** — Pure-JS TF-IDF (1–2 n-grams) + Logistic Regression fused with mood, stress, sleep, and emotion lexicon shares. Shows exact per-term log-odds highlights (risk vs. protective), score breakdown, and interactive sensitivity sliders.
- **Crisis Safeguard** — 13 crisis regex patterns (checked client-side while typing and enforced server-side) force a **High Risk (`88`)** flag and surface 24×7 helpline contacts immediately.
- **Personalised Coping Steps** — 15 non-clinical activities ranked by dominant emotion, mood/stress/sleep signals, and keyword-frequency-weighted themes.
- **Longitudinal Dashboard (`/dashboard`)** — Least-squares trend slope, moving average, streak counter, `7D`/`14D`/`30D`/`All` filters, accessible SVG charts with a data-table toggle, and print-ready summary CSS.
- **Built-in Self-Care Tools** — **Breathing Sanctuary** (`/breathing`: Box 4-4-4-4, 4-7-8, Coherent 5-5 canvas pacer, optional Web Audio tone, 5-4-3-2-1 grounding) and **Thought Studio** (`/cbt`: 3-step cognitive restructuring across 6 distortions).
- **Privacy & Security** — `scrypt` password hashing, Fernet encryption at rest (emails, notes, analysis JSON), CSRF tokens, `httpOnly`/`sameSite` cookies, login lockout & rate limits, CSP/HSTS/XFO headers, HMAC-SHA256 signed model artifact, ownership-enforced queries, JSON data export, and atomic cascade account deletion.
- **Stealth Veil & Themes** — One-key (`Esc`) decoy screen for shared spaces, plus Light / Dark / System theming with pre-paint anti-FOUC initialization. Responsive and verified from `320px` to `1920px`.

---

## Quick Start

```bash
git clone https://github.com/learnerloki/MindGuard.git
cd MindGuard
npm install

# Optional: seed demo@mindguard.local / DemoPass2026 (11 check-ins)
node mindguard-cli.js seed-demo

# Start server (default http://0.0.0.0:8000)
npm start

# Run automated test suite (34 tests via native node:test)
npm test
```

On first boot, MindGuard initializes SQLite (`data/mindguard.db`, WAL mode, schema `v1`), generates local encryption keys if env vars are unset, and verifies/signs `data/risk_model.json`.

### CLI Commands

```bash
node mindguard-cli.js seed-demo                     # Seed sample student account
node mindguard-cli.js create-admin you@example.com  # Create operator (muted password prompt)
node mindguard-cli.js train                         # Retrain & HMAC-sign ML model
node mindguard-cli.js migrate [--backup-dir <path>] # Backup & migrate legacy DB to v1
```

---

## Deploying (Render / Railway / Fly.io)

MindGuard is a **single monolithic process** (frontend + API + ML + SQLite), so you only need **one web service** — not separate frontend/backend deployments.

- **Build:** `npm install` · **Start:** `npm start`
- **Bind:** Automatically listens on `process.env.HOST || '0.0.0.0'` and `process.env.PORT || 8000`.
- **Environment variables:**

| Variable | Required in Prod | Description |
|---|---|---|
| `NODE_ENV` | Yes | Set to `production` (disables dev `/styleguide` route → `404`) |
| `MINDGUARD_COOKIE_SECURE` | Yes | Set to `1` behind HTTPS (marks cookies `Secure` + enables HSTS) |
| `MINDGUARD_SECRET_KEY` | Yes | Random string for session & model HMAC signing |
| `MINDGUARD_FIELD_KEY` | Yes | 32-byte base64url key for Fernet encryption at rest |
| `MINDGUARD_DB` | With disk | Path on persistent volume (e.g., `/data/mindguard.db`) |
| `MINDGUARD_DATASET` | Optional | Path to custom labelled CSV (`text,label`) for `train` |

Generate a 32-byte key:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

> **Note:** Serverless platforms with ephemeral/read-only disks (such as Vercel) are not suited for MindGuard's local SQLite database without migrating storage to a hosted DB (e.g., Postgres or Turso).

---

## Architecture

```text
mindguard-cli.js                  Management CLI (seed, admin, train, migrate)
src/
├── http-server.js                HTTP listener & graceful shutdown (WAL checkpoint)
├── express-app.js                Express 5, Nunjucks filters, sessions, headers, routers
├── app-config.js                 Paths, policies, crisis contacts, env/persisted keys
├── sqlite-database.js            better-sqlite3 connection, WAL, CHECK constraints
├── crypto-security.js            scrypt, Fernet, CSRF, rate limiter, security headers
├── middleware/                   auth-guard.middleware.js
├── ml/                           text-risk-classifier, training-dataset, emotion-lexicon
├── services/                     pipeline, risk-fusion, coping-recommender, trend-analytics, checkin-records, demo-seed
└── routes/                       public-pages, authentication, checkin, account, admin
public/
├── css/                          design-tokens, layout-base, ui-components, mindguard-styles, print-summary
├── js/                           theme-bootstrap, client-interactions, wellbeing-charts
└── images/                       mindguard-brand-logo.png
views/                            19 Nunjucks templates (unique kebab-case names)
test/
└── mindguard-integration.test.js 34 unit, security, DB, ML & HTTP tests
data/                             SQLite DB, keys & .sig (gitignored); synthetic risk_model.json
```

### Routes

| Access | Endpoints |
|---|---|
| **Public** | `/`, `/breathing`, `/cbt`, `/model`, `/resources`, `/privacy`, `/login`, `/register` (`/styleguide` dev-only) |
| **Auth required** (`303`) | `/dashboard`, `/checkin`, `/checkin/:id`, `/history`, `/account`, `/account/export`, `/account/password`, `/account/delete`, `/logout` |
| **Admin only** (`403`) | `/admin`, `/admin/unlock/:id` |

---

## Crisis Resources

- **Tele-MANAS (India, free, 24×7):** `14416` or `1-800-891-4416`
- **KIRAN (India):** `1800-599-0019`
- **Emergency (India):** `112`
- **International:** [findahelpline.com](https://findahelpline.com)

---

## Limitations

- **Synthetic seed model:** `data/risk_model.json` is trained on 960 balanced synthetic English posts (`480`/`480`, `1186` features). Its holdout metrics on `/model` reflect that seed set — **not** real-world clinical accuracy. Pass a real labelled CSV via `MINDGUARD_DATASET` and run `node mindguard-cli.js train` for actual screening use.
- **Not a medical device:** Scores and coping suggestions are for reflection and early help-seeking only.
- **English only:** Non-English, emoji-only, and out-of-vocabulary inputs return a neutral prior (`0.5`) rather than inflating risk.
- **Single-instance defaults:** Rate limiting is in-memory and SQLite is local; multi-instance deployments need a shared store and hosted DB.

---

## License

[MIT](LICENSE)
