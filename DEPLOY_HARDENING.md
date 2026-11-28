# Pitara — deployment hardening

## Environment checklist (production)
- `NODE_ENV=production`, `COOKIE_SECURE=true` (also enables the HSTS header), HTTPS in front (Caddy / nginx / platform).
- Strong `ADMIN_PASSWORD`; change it after first login; remove it from the environment afterwards.
- `SITE_URL` set at build time (`node tools/build.js`) so canonical/hreflang/sitemap are correct.
- SMTP: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` (without them nothing is e-mailed and verification is not enforced).
- Persistent volume for `DB_PATH` and `UPLOAD_DIR`; daily `node tools/backup.js` + copy of the upload directory; test a restore.
- Reverse proxy: request size limit ≥ `MAX_UPLOAD_MB`, rate limit for `/api/events` and `/api/auth/*`, gzip/brotli, forward real client IP (the server hashes IPs; it never stores them in events).

## Upload scanning hook (implemented)
Set `UPLOAD_SCAN_CMD=/path/to/scanner` (optional `UPLOAD_SCAN_TIMEOUT_S`, default 30). After an APK/file is stored (first upload and file replacement) the server runs `scanner <file>` without a shell. Exit code 0 = clean. Non-zero, timeout or a missing scanner = **fail closed**: the file is deleted and the API returns `422 {"error":"scan_failed"}` (logged as a warning). Example wrapper for ClamAV: a script that runs `clamdscan --fdpass "$1"` and exits with its status. The call is synchronous, so use a fast daemon scanner (clamdscan), not a cold `clamscan`. Moderator review stays the second line of defence. The developer UI shows the generic upload error for `scan_failed` (no dedicated message yet).

## Object storage option (NOT implemented — design)
Uploads are written to `UPLOAD_DIR` (`server/workflow.js`, `server/images.js`). To use S3-compatible storage without new dependencies in the app, mount a bucket as a volume (s3fs / rclone mount) at `UPLOAD_DIR`, or add a storage adapter (`put/get/stream/delete`) in front of those two modules and keep downloads streaming through the server so Range/resume and permission checks keep working. Do not serve bucket URLs directly: approval state and suspension must stay enforced by the server.

## Android + Chrome APK download — manual check on a real phone
1. Open the HTTPS site in Chrome on Android, open an approved app, tap Download.
2. Chrome warns "this type of file can harm your device" → Keep. The file must finish (`Content-Length`, `ETag`, Range are served).
3. Interrupt the download (airplane mode) and resume: it must resume, not restart.
4. Open the APK → install; the SHA-256 shown on the app page must match `sha256sum` of the downloaded file.
5. Suspend the app in the admin panel → the same URL must return 404.
