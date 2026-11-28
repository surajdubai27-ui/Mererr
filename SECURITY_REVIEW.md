# Pitara — security review (self-review of the code in this repo; NOT an external audit)

**Verified in code / tests**
- Passwords: scrypt. Sessions: `HttpOnly`, `SameSite=Lax`, `Secure` when `COOKIE_SECURE=true`.
- CSRF: every mutating `/api` call needs `X-Requested-With: pitara` (tested: missing header → 403).
- Headers: CSP (`default-src 'self'`, `script-src 'self'`, `frame-ancestors 'none'`), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, HSTS when `COOKIE_SECURE=true`.
- Permissions (tests/admin.test.js, tests/part3.test.js): moderator vs admin matrix, last-admin lock, self-suspend block, developer cannot self-verify, curation admin-only, analytics scoped per developer, private/suspended profiles hidden, collections owner-only.
- Privacy: analytics stores only per-app daily counters (no user id, no IP); DNT / Sec-GPC honoured; browser opt-out; recommendations use only the user's own saved/downloaded/rated apps and can be turned off or reset.
- Suspended/unapproved apps: 404 on page, media and download.

**Findings / open items**
1. **Malware scanning is an optional hook** (`UPLOAD_SCAN_CMD`, fail-closed, tested) — but no scanner ships with the app; you must install one (e.g. ClamAV) and set it before public launch.
2. CSP no longer allows inline **scripts** (`script-src 'self'`; the one bootstrap line moved to `js/early.js`). `style-src` still has `'unsafe-inline'` because the UI sets style attributes; removing it needs a refactor of those attributes.
3. `/api/events` is limited to 120 requests/minute per IP (in memory, single instance) plus per-visitor/day de-duplication; keep a proxy rate limit too.
4. **Without SMTP**, e-mail verification is not enforced and reset links go to the server log. Configure SMTP before launch.
5. Single-process SQLite: fine for modest traffic; plan backups and a migration path before scaling out.
6. Not covered by automated tests: real Android/Chrome download, load/performance, an external penetration test.
