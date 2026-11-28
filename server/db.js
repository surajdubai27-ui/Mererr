"use strict";
const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");

/** Opens the DB and applies pending migrations (each file runs once, in order, in a transaction). */
function open(file) {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))");
  const dir = path.join(__dirname, "migrations");
  const done = new Set(db.prepare("SELECT name FROM schema_migrations").all().map((r) => r.name));
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith(".sql")).sort()) {
    if (done.has(f)) continue;
    db.exec("BEGIN");
    try {
      db.exec(fs.readFileSync(path.join(dir, f), "utf8"));
      db.prepare("INSERT INTO schema_migrations(name) VALUES (?)").run(f);
      db.exec("COMMIT");
    } catch (e) { db.exec("ROLLBACK"); throw new Error(`Migration ${f} failed: ${e.message}`); }
  }
  return db;
}
module.exports = { open };
