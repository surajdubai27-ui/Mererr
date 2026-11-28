# Pitara — Hinglish-first language system

Open `index.html` in a browser (no build step). New visitors see **Hinglish**; English and Hindi are in the language switcher. The choice is remembered (localStorage + cookie) and can be forced with `?lang=hinglish|en|hi`. `?i18n=debug` wraps every string in ⟦ ⟧ so untranslated or hardcoded text is easy to spot.

## Structure
- `locales/hinglish.js`, `en.js`, `hi.js` — all user-facing text (241 keys each, same structure).
- `js/i18n.js` — engine: `t(key, params)`, plurals (`_one`/`_other`), Indian number/date formats, fallback chain (active → Hinglish → English), persistence, `<html lang>`, title, meta description, og:locale, hreflang.
- `js/switcher.js` — keyboard-accessible switcher (Arrow keys, Home/End, Enter/Space, Esc, 44px targets).
- `js/app.js` — router and pages: discovery + search + verified filter, detail page with trust panel, wishlist, collection, notifications, developer portal, admin review queue + reports, login/signup, settings, help, legal, 404.
- `css/styles.css` — design tokens on `:root`, dark/light via `prefers-color-scheme`, wrapping layouts for long Hinglish/Hindi labels.

## Add a language
1. Copy `locales/en.js` to `locales/<id>.js`, change `_meta` and translate.
2. Add a `<script>` tag in `index.html` and the id to `order` in `js/i18n.js`.
3. Add it to `LANGS` in `tools/check-locales.js`.

## Deploy (per-language URLs + SEO)
`SITE_URL=https://yourdomain.com node tools/build.js` writes `dist/`:
- `/` Hinglish (default) · `/en/` English · `/hi/` Hindi, each pre-rendered in its language
  (html lang, title, description, og:*, canonical, hreflang incl. x-default) so crawlers and no-JS users see real content.
- `sitemap.xml` and `robots.txt`. Deploy the contents of `dist/` to any static host.
- In the browser, switching language updates the URL (`/` ⇄ `/en/` ⇄ `/hi/`), keeps the `#/route`, and a returning visitor's saved language is mirrored into the URL.
- Limitation: app/detail pages use hash routes (`#/app/...`), which search engines don't index separately. For indexable app pages, give each app a real URL (e.g. `/app/pixel-pals/`) when the backend is added.

## Checks
- `node tools/check-locales.js` — key and placeholder parity, no Devanagari in Hinglish, keys used but missing, hardcoded text in HTML.
- `node tools/test-engine.js` — engine unit tests.

## Notes
- Developer descriptions are shown in the language the developer wrote them (tagged with `lang`), never auto-translated; translation needs the developer's opt-in checkbox.
- Verified/unverified is always icon + text, never colour alone. Download source, developer identity, version, last verification and checksum are on every detail page.
- **Real now:** registration, login, logout, sessions, password reset API, roles and admin user management (see Backend below). **Still demo stubs (in-memory / localStorage):** app catalogue, uploads, moderation queue, reports, wishlist, notifications, developer portal. For real SEO serve per-locale URLs; the client-side hreflang is a hint only.
- Legal pages are placeholder copy; have them reviewed (and the translations) before launch.

## Backend (Phase 1–2 — done)
Zero-dependency Node server (`node:http`, built-in `node:sqlite`, `crypto`). Needs **Node >= 22.13**.

```
cp .env.example .env      # set ADMIN_EMAIL + ADMIN_PASSWORD (first admin is created on first start)
npm run build             # pre-render dist/
npm start                 # serves dist/ and /api on http://localhost:3000
npm test                  # engine tests + 13 backend tests
npm run backup            # consistent SQLite backup -> data/backups (keeps newest 14)
```

- **DB:** SQLite (`data/pitara.db`, WAL). Versioned migrations in `server/migrations/*.sql`, applied automatically once each, in a transaction.
- **Security:** scrypt password hashes, random session tokens (only the SHA-256 is stored), httpOnly + SameSite=Lax cookies (`COOKIE_SECURE=true` behind HTTPS), CSRF header check, per-IP rate limits on login/signup/reset, generic login errors, input validation, security headers, path-traversal-safe static server.
- **Roles:** admin / moderator / developer / user, enforced on the server. Self-registration can only create `user` or `developer`. Only admins change roles; the last active admin cannot be demoted or suspended. Suspending a user revokes their sessions. Admin actions are written to `audit_logs`.
- **API:** `POST /api/auth/{register,login,logout,forgot,reset}`, `GET /api/auth/me`, `GET /api/admin/users` (admin/mod), `PATCH /api/admin/users/:id` (admin), `GET /api/admin/audit` (admin), `GET /api/health`.
- **Missing service - email:** no SMTP is configured, so password-reset links are **printed to the server log**, not emailed. Plug a mail sender into the `/api/auth/forgot` handler before launch.
- **Not yet in the UI:** forgot-password form (API works), admin user-management screen.
- **Scaling note:** rate limits are in-memory (single instance). For multiple instances, move sessions/limits to a shared store.

## Backend (Phase 3–6 core — API done, UI not wired yet)
`server/catalog.js` + migration `002_catalog.sql` (8 new tables). Covered by `tests/catalog.test.js` (8 tests).

- **Developer portal:** `PUT/GET /api/dev/profile`, `POST/GET /api/dev/apps`, `PATCH /api/dev/apps/:id`, `PUT /api/dev/apps/:id/versions?version=&file=&changelog=` (raw binary body).
- **Uploads:** size cap (`MAX_UPLOAD_MB`, default 100), extension allow-list (.apk .zip .exe .msi .dmg .deb .appimage), SHA-256 computed server-side, stored under a random key in `UPLOAD_DIR` (outside `dist/`, never served statically).
- **Moderation (admin/moderator):** `GET /api/admin/submissions`, `POST /api/admin/versions/:id/review` (approve / reject + reason; developer is notified; wishlisted users get update alerts), reports (`GET/PATCH /api/admin/reports`). Admin-only: developer verification and verified-app badge / suspend.
- **Downloads:** `GET /api/download/:versionId` — approved versions only, tracked, `X-Checksum-SHA256` header, history at `GET /api/me/downloads`.
- **Users:** wishlist, reviews (1 per user, no self-reviews), reports, notifications.
- **Analytics:** `GET /api/dev/analytics`, `GET /api/admin/analytics`.

## Frontend now wired to the backend
- Catalogue, app detail, reviews, downloads (`/api/download/:id`), wishlist sync, notifications, download history → real API. The built-in demo apps are shown **only** when no backend answers (static preview).
- Developer portal: real app creation + file upload + version upload; Admin: real review queue (reject asks for a reason), reports, analytics, studio approvals. Signup has a "developer" option.
- **Modding Studio** (`#/studio`, `server/studio.js`, migration 003): Netflix-style rows, search/categories, YouTube / Google Drive / Vimeo embeds (CSP allow-listed), external-open for other https links, user suggestions with manual approval (moderators publish directly).

## Not done yet (honest list)
Screenshots upload · public developer/user profiles and developer-profile form · AI recommendations (needs an API key + decision on data) · email delivery for password reset (links go to the server log) · malware scanning of uploads (required before public launch) · object storage (files are on local disk) · admin user-management and audit-log screens (APIs exist) · browser/mobile visual testing (only API + build tests were run) · Drive videos only play if the file is shared publicly.

## Android APK distribution (Part 1)
See `DEVELOPMENT_STATUS.md` for the full inventory, limits and roadmap. APK uploads require versionCode, minSdk and ABIs; the server validates APK structure; downloads support resume (Range) and send `application/vnd.android.package-archive`.


## Part 2 (accounts & workflows) — what is in the box
- API: workflow, media, accounts, admin (see `server/workflow.js`, `accounts.js`, `admin.js`); migration `005_workflow.sql`.
- E-mail: set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` (see `.env.example`). Without them nothing is e-mailed, links are written to the server log, and e-mail verification is not enforced (set `REQUIRE_VERIFIED_EMAIL=true` to force it once SMTP works).
- Account UI lives in `js/portal.js`; see `DEVELOPMENT_STATUS.md` for what is still pending.


## Part 2 status
Accounts, developer workflow, admin/moderator panel, reviews, collections and public profiles are implemented. See DEVELOPMENT_STATUS.md ("Part 2 — FINAL status") for what is verified and what is pending (real-browser test pass). Tests: `npm test`. E2E seed helper: `tests/e2e/seed.js`.


## Part 3 status
Dynamic home sections, discovery filters, anonymous analytics + charts, rule-based recommendations, Studio dashboard are implemented. See DEVELOPMENT_STATUS.md ("Part 3 — status"), DEPLOY_HARDENING.md and SECURITY_REVIEW.md. Browser tests: `tests/e2e/*.py` (seed with `tests/e2e/seed.js`).
