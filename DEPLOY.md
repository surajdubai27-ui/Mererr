# Deploy Pitara (one Node server: API + site + uploads)

Needs **Node 22.5+** and a **persistent disk** (SQLite database + uploaded files live there). Static hosts (Netlify/GitHub Pages) can't run this.

## Option A — Render (easiest)
1. Push this folder to a GitHub repo → Render → New → Blueprint → pick the repo (uses `render.yaml`).
2. Fill `SITE_URL` (your https URL), `ADMIN_EMAIL`, `ADMIN_PASSWORD`. Deploy. (Disk = paid "Starter" plan.)
3. Open the site, log in with the admin email/password, then change nothing else — first start creates the admin.

## Option B — Any VPS / Railway / Fly (Docker)
```
docker build --build-arg SITE_URL=https://yourdomain.com -t pitara .
docker run -d -p 3000:3000 -v pitara-data:/data \
  -e ADMIN_EMAIL=you@example.com -e ADMIN_PASSWORD='long-strong-password' pitara
```
Put HTTPS (Caddy / nginx / platform) in front. Mount a volume at `/data`.

## After deploy
- Backups: `node tools/backup.js` (run daily via cron; also copy `UPLOAD_DIR`).
- Password-reset emails are not sent yet (links go to the server log).
- Before public launch: add malware scanning for uploads.
