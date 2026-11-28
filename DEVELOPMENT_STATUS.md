# PITARA — Development Status
_Last updated: Part 2 backend + account UI done; developer editor / admin panel / reviews / collections UI pending. Tests: 33 passing (`npm test`). Locale check: 0 errors._

## Architecture (kept, not rewritten)
Vanilla JS SPA (`index.html`, `js/`, `css/`, `locales/` hinglish/en/hi) + zero-dependency Node 22 server (`server/`) + SQLite (`node:sqlite`) with numbered migrations (`server/migrations/001–004`). Uploads on local disk (`UPLOAD_DIR`). Why: no new dependencies, one deployable unit; SQLite+disk is fine for a single server — move to Postgres + object storage when traffic requires it (Part 3 notes).

## Inventory
**A. Fully implemented and working (real backend, tested)**
Registration/login/logout, scrypt-style password hashing, sessions, rate limiting, CSRF header, role checks on server (admin/moderator/developer/user) · admin role/status API + audit log API · migrations + backup tool · 3 languages, dark/light, responsive UI, SEO build · real catalogue from DB · app detail · wishlist sync · reviews (create/update, one per user, no self-review) · reports (create, resolve) · notifications (approved / rejected / new version) · developer app creation · **APK upload with server-side structural validation** · approval queue (approve / reject + reason) · **Chrome APK download** (APK media type, Content-Disposition, Range/resume, availability probe, tracked once, SHA-256 + ETag headers) · version history on detail page · download history · basic admin & developer analytics (real counts) · Modding Studio basics (submit link, manual approval, YouTube/Drive/Vimeo embeds, external open).

**B. Partially implemented**
Developer portal (create + upload only: no drafts, edit, resubmit, icon, screenshots, tags, features) · Admin panel (queue, reports, studio approvals: no user-management or audit-log screens, categories, request-changes, unpublish) · Reviews (no edit/delete UI, no review reports) · Password reset (backend token flow; no email sending, no UI wiring check) · Analytics (totals only, no trends/charts) · Collections (download-based, local + synced history; no named collections) · Notifications (no preferences, no security alerts) · Studio (no featured, creator info, management dashboard).

**C. Frontend demonstration only**
Built-in demo apps (shown **only** when no backend answers) · Settings "display name" (localStorage only).

**D. Completely missing**
Icons & screenshots · tags · platform filter · sorting · pagination · developer search · share button · features list · dynamic homepage sections (featured, editor's picks, latest updates, featured developers, recommended) · public profiles + privacy · developer verification requests · moderator-scoped permissions · email delivery + email verification · account settings · AI/rule-based recommendations · event-based analytics · malware scanning · object storage.

**E. Added in this part (Part 1)**
Migration 004 (platform, versionCode, minSdk, ABIs, detected ABIs, unique versionCode) · APK inspector (ZIP structure, AndroidManifest.xml, dex/resources, real native-lib ABIs, declared-ABI cross-check) · required Android metadata for .apk · Range/206/416 downloads · `?check=1` probe · file-size integrity check at download · Android/desktop/other-browser notes · post-download install guide (user stays in control) · version-history table with per-version downloads · checksum disclaimer · release notes + versionCode/minSdk/ABI fields in developer form · 2 new test groups.

## Honest limits (Part 1)
- versionCode / minSdk are **declared by the developer**; the server verifies the file is a structurally valid APK and cross-checks ABIs, but does not parse the binary manifest or verify the APK signature.
- A matching checksum only proves the file is unchanged since upload — not that it is safe. No APK is labelled "security-verified"; the existing "verified" badge is admin-assigned only.
- Not tested on a real Android phone / Chrome yet (API-level tests only). Do this after deploy.
- Local-disk storage; no malware scanning.

## Known bugs / risks
None known in tested paths. Untested: real-browser UI flows, mobile layouts of new form fields.

## Required configuration (production)
`NODE_ENV=production`, `COOKIE_SECURE=true`, `TRUST_PROXY=true`, `SITE_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `DB_PATH`, `UPLOAD_DIR`, `MAX_UPLOAD_MB`; persistent disk. See `DEPLOY.md`. SMTP (later, Part 2) for email.

## Roadmap
- **Part 1 — DONE:** audit, status doc, Android APK distribution.
- **Part 2 — Accounts & workflows:** developer submission workflow (draft → submitted → under review → changes requested/approved/rejected → published, edit, resubmit) + icon/screenshots/tags/features · developer verification requests · full admin/moderator panel (users, audit log UI, categories, request changes, publish/unpublish, moderator-scoped permissions) · account settings, password recovery UI, email verification (SMTP) · review edit/delete + review reports · named collections + public profiles with privacy · notification preferences + security alerts.
- **Part 3 — Discovery, intelligence, launch:** dynamic homepage sections · discovery (sort, tags, platform filter, developer search, pagination) · share button · event-based analytics with trend charts · recommendation engine (rule-based, user-controlled personalization) · Studio dashboard (featured, creator info, management) · full test pass (3 languages, mobile, Android Chrome) · deployment hardening docs (upload scanning hook, object storage option).

## Part 2 status (accounts & workflows)
**DONE + tested (backend, migration 005):** release workflow (draft→submitted→under_review→changes_requested/approved/rejected→published, resubmit, withdraw, delete draft, file replace, auto-publish toggle, internal moderator notes, feedback history) · icon/screenshot upload (real-byte PNG/JPEG validation, size/dimension limits, stored in uploads/media outside dist, served with nosniff + sandbox CSP, private until published) · tags + features + short description · only PUBLISHED releases downloadable · developer verification requests (admin-only decision, proof code, notification) · moderator-vs-admin permission split (moderators: own claimed review tasks, notes, reports, review removal; never users/roles/publish/badges) · multi-admin safety (last-admin lock, self-suspend block, audit) · admin APIs: users (search/paging), audit (filter/paging), categories CRUD, app list/metadata edit/takedown+restore/remove · reviews edit/delete/report + moderator removal · named collections · public profiles with per-section privacy · notification history/paging/delete + preferences · security alerts (password/email/role changed; not switchable) · SMTP mailer (own client, STARTTLS/TLS, refuses plaintext AUTH) + 3-language templates · email verification, email change, password change/reset mail.
**UI DONE (js/portal.js, verified in a real browser at 375px):** forgot/reset password screens (`#/login/forgot`, `#/login/reset?token=`), email verify + confirm-email-change landing pages, verify banner with resend (says plainly when SMTP is not configured), settings: server-saved name/language, change email, change password, sign out other devices, public-profile privacy toggles, notification preferences (security locked on), developer verification request form with proof code; notifications page: paging, clear-read, texts for all new kinds (3 languages).
**PENDING (frontend only):** developer app editor (drafts, icon/screenshots, tags, features, versions, submit/withdraw/publish, feedback history) · admin/moderator panel tabs (queue with claim + request-changes dialog, users, apps, developers/verification decisions, categories, audit, review reports) · review edit/delete/report buttons · named collections page + public profile page (`#/u/<handle>`; the API exists, profile privacy settings are already saved) · dynamic categories from `/api/categories` in filters/forms · `tests/admin.test.js` (permission matrix, categories, verification decisions, reviews, profiles, collections).
**Needs your credentials:** SMTP_HOST/PORT/USER/PASS/FROM (see .env.example). Without them nothing is e-mailed (links go to the log) and verification is not enforced.
**Behaviour changes:** moderators can no longer list users (403); `/api/me` added; reset link unchanged (`#/login/reset?token=`).

## Part 2 — progress checkpoint (second half)
**DONE in this checkpoint:** js/admin-panel.js (accessible tabs: Queue [claim/release, detail view, decision dialog, internal notes, publish/unpublish, Studio approvals], Reports [app + review reports, remove review], Users, Apps, Developers [verification], Categories, Audit [search + load more]); old static admin HTML replaced by #admin-panel; `adm.*` locale keys (167, 3 languages, check-locales 0 errors). Earlier: dev editor, modal helper, categories from API, reviews UI.
**NOT YET DONE:** js/community.js (collections page, add-to-collection on app page, public profile #/u/<handle>, nav link) - tests/admin.test.js - Playwright smoke test (admin panel has NOT been run in a real browser yet) - final docs + README update - Part 3 prompt.

## Part 2 — FINAL status
**Complete (built + tested):** whole Part 2 backend · account UI · developer app editor · dialog helper · dynamic categories · reviews UI · admin/moderator panel (7 tabs) · **js/community.js** (collections page `#/collections`: create/edit/public toggle/delete, add/remove apps, 20/100 limit messages; "Add to collection" on app page; public profile `#/u/<handle>` rendering only API-returned sections, 404 view, no e-mail; nav link for logged-in users) · locale keys `coll.*`, `prof.*` (3 languages) · **tests/admin.test.js** (8 groups: permission matrix, last-admin/self-suspend, categories, developer verification, admin edit/takedown/remove, reviews, profiles/privacy, collections limits).
**Tests actually run:** `npm test` (see last run in the Part 2 report) · `node tools/check-locales.js` = 0 errors.
**Real-browser pass DONE (tests/e2e/admin_e2e.py, Playwright chromium, 44 checks, 0 failed):** admin 7 tabs + Arrow/Home/End, claim/release, decision dialog (note required), reports + review removal, users (role change, last_admin, self_suspend errors), apps (edit/suspend/restore), developer verification (reject needs note, approve), categories (add/deactivate/delete), audit search, moderator sees only 2 tabs + API 403, developer editor opens, collections (create/rename/toggle/add/remove/delete/too_many message), add-to-collection on app page, public profile (allowed sections only, no email, private/unknown -> 404 view), 3 languages x dark/light x 375/1100px (no horizontal scroll, no raw locale keys, no JS errors). Run: start server on :3055 with a fresh DB, `node tests/e2e/seed.js`, `python3 tests/e2e/admin_e2e.py`.
**Extra browser pass DONE (tests/e2e/extra_e2e.py, 11 checks, 0 failed):** audit load-more (50 -> 80 rows) · Studio approval from the admin queue (user submit = pending, approve -> public) · developer editor: withdraw + resubmit version, icon upload, screenshot upload, media delete, metadata save, no JS errors.
**Not exercised:** real Android phone / Chrome APK download (needs a physical device; manual steps go in the Part 3 test pass).
**Needs your credentials:** SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS / SMTP_FROM (see .env.example). Without them nothing is e-mailed and verification is not enforced.


## Part 3 — status (this checkpoint)
**Complete (built + tested):**
- Dynamic homepage (`GET /api/home`, `js/part3.js`): featured, trending (real downloads/views, last 7 days), recently added, popular categories, verified, editor's picks, recommended, latest updates (apps with ≥2 approved versions), featured developers. Empty sections are hidden. Curation UI for admins on `#/analytics` (featured / editor's pick / featured developer).
- Discovery (`#/discover/<filters>`): sort, category, tag, platform, device Android version (min SDK), developer search, verified only, pagination, all filters together (URL = shareable state); share button on app page (Web Share API, clipboard fallback).
- Analytics: anonymous daily counters (views, shares) + real downloads; trend charts (inline SVG) for developers (own apps) and staff (whole site); Do-Not-Track / Sec-GPC honoured; browser opt-out. New endpoints are `/api/dev/analytics/trends` and `/api/admin/analytics/trends` (the older totals endpoints are unchanged).
- Rule-based recommendations: only from the user's own saved/downloaded/rated apps; reason text shown only when its rule matched; turn off/on, dismiss, restore dismissed.
- Modding Studio dashboard: "My submissions" with status counts.
- Docs: DEPLOY_HARDENING.md, SECURITY_REVIEW.md (HSTS header added when COOKIE_SECURE=true).
**Tests actually run:** `npm test` (55 tests incl. tests/part3.test.js) · `tests/e2e/part3_e2e.py` (23 checks, 0 failed) · `tests/e2e/admin_e2e.py` (44/0; one earlier run showed a Home/End keyboard-tab timing flake, a wait was added) · `tests/e2e/extra_e2e.py` (11/0) · `check-locales` 0 errors.
**Added after:** upload scan hook (`UPLOAD_SCAN_CMD`, fail-closed) and `/api/events` rate limit (120/min/IP), tested in tests/hardening.test.js.
**Not done / honest limits:** object-storage adapter is a documented design only; no scanner binary is bundled; real Android phone + Chrome APK check needs a physical device (steps in DEPLOY_HARDENING.md); no external security audit; recommendations are simple rules (no ML) and need existing activity to show anything.
**Needs your credentials:** SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS / SMTP_FROM.

**Final hardening pass:** inline script removed + `script-src 'self'` (browser e2e admin 44/0 and Part 3 23/0 re-run on it, no console errors) · developer editor shows a clear message for `scan_failed` (3 languages). `npm test` 57/57.
**Still not done (cannot be done/verified here):** object-storage adapter (needs a real S3 endpoint to verify; mount-as-volume option documented) · real Android phone APK check · SMTP delivery (needs your credentials).
