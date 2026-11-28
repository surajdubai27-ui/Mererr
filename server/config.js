"use strict";
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");

// Minimal .env loader (no dependency). Real environment variables win.
try {
  for (const line of fs.readFileSync(path.join(root, ".env"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
} catch (e) { /* no .env file */ }

const env = process.env;
module.exports = {
  root,
  port: Number(env.PORT) || 3000,
  prod: env.NODE_ENV === "production",
  dbPath: path.resolve(root, env.DB_PATH || "data/pitara.db"),
  adminEmail: (env.ADMIN_EMAIL || "").toLowerCase(),
  adminPassword: env.ADMIN_PASSWORD || "",
  cookieSecure: env.COOKIE_SECURE === "true",
  siteUrl: (env.SITE_URL || "http://localhost:3000").replace(/\/+$/, ""),
  uploadDir: path.resolve(root, env.UPLOAD_DIR || "data/uploads"),
  maxUploadMb: Number(env.MAX_UPLOAD_MB) || 100,
  sessionDays: 7,
  roles: ["admin", "moderator", "developer", "user"]
};
