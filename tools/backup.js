#!/usr/bin/env node
/* Consistent online backup of the SQLite DB: node tools/backup.js  → data/backups/pitara-<timestamp>.db
   Keeps the newest 14 backups. Schedule with cron, e.g.  0 3 * * *  cd /app && node tools/backup.js */
const fs = require("fs"), path = require("path");
const { DatabaseSync } = require("node:sqlite");
const cfg = require("../server/config");
const dir = path.join(path.dirname(cfg.dbPath), "backups");
fs.mkdirSync(dir, { recursive: true });
const out = path.join(dir, "pitara-" + new Date().toISOString().replace(/[:.]/g, "-") + ".db");
const db = new DatabaseSync(cfg.dbPath);
db.exec(`VACUUM INTO '${out.replace(/'/g, "''")}'`);
db.close();
fs.readdirSync(dir).filter((f) => f.endsWith(".db")).sort().reverse().slice(14).forEach((f) => fs.unlinkSync(path.join(dir, f)));
console.log("Backup written:", out);
