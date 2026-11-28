"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const cfg = require("./config");
const { open } = require("./db");
const sec = require("./security");
const { validate } = require("./validate");
const { HttpError } = require("./util");
const { createMailer } = require("./mailer");
const tpl = require("./mail-templates");

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".xml": "application/xml", ".txt": "text/plain; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json" };

function log(level, msg, extra) { console.log(JSON.stringify(Object.assign({ t: new Date().toISOString(), level, msg }, extra))); }

function createApp(opts) {
  opts = opts || {};
  const db = open(opts.dbPath || cfg.dbPath);
  const staticDir = opts.staticDir || path.join(cfg.root, "dist");
  const loginLimit = sec.rateLimiter(10, 15 * 60 * 1000);
  const signupLimit = sec.rateLimiter(10, 60 * 60 * 1000);
  const forgotLimit = sec.rateLimiter(5, 60 * 60 * 1000);
  const mailer = opts.mailer || createMailer();
  const q = {
    userByEmail: db.prepare("SELECT * FROM users WHERE email = ?"),
    userById: db.prepare("SELECT id,email,name,role,status,created_at,email_verified,lang FROM users WHERE id = ?")
  };
  const DUMMY_HASH = sec.hashPassword("dummy-password-for-timing");

  function audit(actor, action, target, detail, ip) {
    db.prepare("INSERT INTO audit_logs(actor_id,action,target,detail,ip) VALUES (?,?,?,?,?)").run(actor ? actor.id : null, action, target || null, detail ? JSON.stringify(detail) : null, ip || null);
  }
  const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, emailVerified: !!u.email_verified, lang: u.lang || "hinglish" });

  /* ---------- shared services for the API modules: notifications (with preferences), e-mail, security alerts ---------- */
  const NOTE_CATEGORY = (kind) => (kind.startsWith("security.") ? "security" : kind === "app.updated" ? "wishlist" : kind.startsWith("app.") ? "submissions" : kind.startsWith("dev.verification") ? "verification" : kind.startsWith("review.") ? "community" : "other");
  const MAIL_KINDS = new Set(tpl.kinds());
  const requireVerified = opts.requireVerifiedEmail !== undefined ? !!opts.requireVerifiedEmail : process.env.REQUIRE_VERIFIED_EMAIL ? process.env.REQUIRE_VERIFIED_EMAIL === "true" : mailer.configured;   // never lock people out when no mail can be sent
  function mailUser(user, kind, params, toEmail) {   // fire-and-forget: a slow or failing SMTP server never blocks or breaks a request
    if (!mailer.configured || !MAIL_KINDS.has(kind)) return;
    const m = tpl.build(kind, user.lang, Object.assign({ name: user.name }, params));
    Promise.resolve(mailer.send({ to: toEmail || user.email, subject: m.subject, text: m.text, html: m.html }))
      .then((r) => { if (r && r.sent === false) log("warn", "email not sent", { kind, reason: r.reason }); })
      .catch((e) => log("error", "email error", { kind, err: String(e && e.message || e) }));
  }
  const svc = {
    mailer, requireVerifiedEmail: requireVerified, publicUser, issueVerification: null,
    isPublic: (a) => a.status === "approved" && !!db.prepare("SELECT 1 FROM app_versions WHERE app_id=? AND status='approved' LIMIT 1").get(a.id),
    notify(userId, kind, data) {
      const cat = NOTE_CATEGORY(kind);
      const pref = cat === "security" ? { in_app: 1, email: 1 } : db.prepare("SELECT in_app,email FROM notification_prefs WHERE user_id=? AND category=?").get(userId, cat) || { in_app: 1, email: 0 };
      if (pref.in_app) db.prepare("INSERT INTO notifications(user_id,kind,data) VALUES (?,?,?)").run(userId, kind, JSON.stringify(data || {}));
      if (pref.email) { const u = db.prepare("SELECT * FROM users WHERE id=?").get(userId); if (u) mailUser(u, kind, Object.assign({ app: data && data.name }, data), null); }
    },
    securityAlert(user, type, params, toEmail) {   // always delivered in-app and by e-mail (when SMTP is configured); cannot be switched off
      db.prepare("INSERT INTO notifications(user_id,kind,data) VALUES (?,?,?)").run(user.id, "security." + type, JSON.stringify(params || {}));
      mailUser(user, type, params, toEmail);
    },
    /* verification / reset / e-mail-change links: test hook, else SMTP, else (clearly labelled) log fallback */
    deliverLink(kind, user, link, toEmail, hook, extra) {
      if (hook) hook(toEmail, link);
      else if (!mailer.configured) log("warn", "EMAIL NOT CONFIGURED (SMTP_* not set) — link written to the log instead of being e-mailed. Do not rely on this in production.", { email: toEmail, kind, link });
      mailUser(user, kind, Object.assign({ link }, extra), toEmail);
    }
  };
  const categories = { has: (slug) => !!db.prepare("SELECT 1 FROM categories WHERE slug=? AND active=1").get(slug) };
  if (!mailer.configured) log("warn", "SMTP is not configured (set SMTP_HOST and SMTP_FROM): no e-mail will be sent; verification is not enforced by default.");

  /* ---------- bootstrap admin (only if none exists and env is set) ---------- */
  function ensureAdmin() {
    const has = db.prepare("SELECT 1 FROM users WHERE role='admin' LIMIT 1").get();
    if (has) return;
    if (!cfg.adminEmail || cfg.adminPassword.length < 8) { log("warn", "No admin exists. Set ADMIN_EMAIL and ADMIN_PASSWORD (min 8 chars) in .env and restart."); return; }
    db.prepare("INSERT INTO users(email,name,password_hash,role,email_verified) VALUES (?,?,?,'admin',1)").run(cfg.adminEmail, "Administrator", sec.hashPassword(cfg.adminPassword));
    log("info", "Initial admin created", { email: cfg.adminEmail });
  }
  ensureAdmin();

  /* ---------- request helpers ---------- */
  function readJson(req) {
    return new Promise((resolve, reject) => {
      if ((!req.headers["content-length"] || req.headers["content-length"] === "0") && !req.headers["transfer-encoding"]) return resolve({});   // bodyless PUT/DELETE
      const ct = String(req.headers["content-type"] || "");
      if (!ct.startsWith("application/json")) return reject(new HttpError(415, "json_required"));
      let size = 0; const chunks = [];
      req.on("data", (c) => { size += c.length; if (size > 100 * 1024) { reject(new HttpError(413, "too_large")); req.destroy(); } else chunks.push(c); });
      req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); } catch (e) { reject(new HttpError(400, "bad_json")); } });
      req.on("error", reject);
    });
  }
  function parseCookies(req) {
    const out = {};
    String(req.headers.cookie || "").split(";").forEach((p) => { const i = p.indexOf("="); if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); });
    return out;
  }
  function setSessionCookie(res, token, maxAgeSec) {
    const parts = ["pitara_sid=" + encodeURIComponent(token), "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=" + maxAgeSec];
    if (cfg.cookieSecure) parts.push("Secure");
    res.setHeader("Set-Cookie", parts.join("; "));
  }
  function send(res, status, body) {
    const data = JSON.stringify(body);
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Content-Length": Buffer.byteLength(data) });
    res.end(data);
  }
  const ipOf = (req) => {
    if (process.env.TRUST_PROXY === "true") { const xf = String(req.headers["x-forwarded-for"] || "").split(",").pop().trim(); if (xf) return xf; }   // last hop = added by our own proxy
    return (req.socket && req.socket.remoteAddress) || "";
  };

  function currentUser(req) {
    const tok = parseCookies(req).pitara_sid;
    if (!tok) return null;
    const s = db.prepare("SELECT user_id, expires_at FROM sessions WHERE token_hash = ?").get(sec.sha256(tok));
    if (!s) return null;
    if (s.expires_at <= new Date().toISOString()) { db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sec.sha256(tok)); return null; }
    const u = q.userById.get(s.user_id);
    return u && u.status === "active" ? u : null;
  }
  function startSession(res, userId) {
    const token = sec.newToken();
    const exp = new Date(Date.now() + cfg.sessionDays * 86400000).toISOString();
    db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,?,?)").run(sec.sha256(token), userId, exp);
    setSessionCookie(res, token, cfg.sessionDays * 86400);
  }
  function requireUser(ctx) { if (!ctx.user) throw new HttpError(401, "unauthenticated"); return ctx.user; }
  function requireRole(ctx, roles) { const u = requireUser(ctx); if (!roles.includes(u.role)) throw new HttpError(403, "forbidden"); return u; }

  /* ---------- routes ---------- */
  const routes = [];
  const route = (method, pattern, fn, ropts) => routes.push({ method, raw: !!(ropts && ropts.raw), re: new RegExp("^" + pattern.replace(/:(\w+)/g, "(?<$1>[^/]+)") + "$"), fn });

  route("GET", "/api/health", async () => ({ status: 200, body: { ok: true } }));

  route("POST", "/api/auth/register", async (ctx) => {
    if (!signupLimit(ctx.ip)) throw new HttpError(429, "rate_limited");
    const v = validate(ctx.body, ["email", "password", "name"]);
    if (v.errors) return { status: 400, body: { error: "validation", fields: v.errors } };
    const wantDev = ctx.body && ctx.body.role === "developer";   // only user|developer may self-register
    if (q.userByEmail.get(v.value.email)) return { status: 409, body: { error: "validation", fields: { email: "taken" } } };
    const lang = ["en", "hi", "hinglish"].includes(ctx.body && ctx.body.lang) ? ctx.body.lang : "hinglish";
    const r = db.prepare("INSERT INTO users(email,name,password_hash,role,lang) VALUES (?,?,?,?,?)").run(v.value.email, v.value.name, sec.hashPassword(v.value.password), wantDev ? "developer" : "user", lang);
    const user = q.userById.get(Number(r.lastInsertRowid));
    audit(user, "auth.register", "user:" + user.id, { role: user.role }, ctx.ip);
    startSession(ctx.res, user.id);
    svc.issueVerification(user);
    return { status: 201, body: { user: publicUser(user) } };
  });

  route("POST", "/api/auth/login", async (ctx) => {
    const v = validate(ctx.body, ["email"]);
    const pw = ctx.body && typeof ctx.body.password === "string" ? ctx.body.password : "";
    if (v.errors || !pw) return { status: 400, body: { error: "validation", fields: v.errors || { password: "required" } } };
    if (!loginLimit(ctx.ip + "|" + v.value.email)) throw new HttpError(429, "rate_limited");
    const row = q.userByEmail.get(v.value.email);
    const ok = sec.verifyPassword(pw, row ? row.password_hash : DUMMY_HASH) && !!row;   // constant-ish time
    if (!ok || row.status !== "active") { audit(null, "auth.login_failed", v.value.email, null, ctx.ip); throw new HttpError(401, "invalid_credentials"); }
    startSession(ctx.res, row.id);
    audit(row, "auth.login", "user:" + row.id, null, ctx.ip);
    return { status: 200, body: { user: publicUser(q.userById.get(row.id)) } };
  });

  route("POST", "/api/auth/logout", async (ctx) => {
    const tok = parseCookies(ctx.req).pitara_sid;
    if (tok) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sec.sha256(tok));
    setSessionCookie(ctx.res, "", 0);
    return { status: 200, body: { ok: true } };
  });

  route("GET", "/api/auth/me", async (ctx) => ({ status: 200, body: { user: ctx.user ? publicUser(ctx.user) : null } }));   // anonymous-friendly (200 + null); /api/me is the authenticated variant

  route("POST", "/api/auth/forgot", async (ctx) => {
    if (!forgotLimit(ctx.ip)) throw new HttpError(429, "rate_limited");
    const v = validate(ctx.body, ["email"]);
    if (v.errors) return { status: 400, body: { error: "validation", fields: v.errors } };
    const row = q.userByEmail.get(v.value.email);
    if (row && row.status === "active") {
      const token = sec.newToken();
      db.prepare("INSERT INTO password_resets(token_hash,user_id,expires_at) VALUES (?,?,?)").run(sec.sha256(token), row.id, new Date(Date.now() + 3600000).toISOString());
      svc.deliverLink("reset", row, `${cfg.siteUrl}/#/login/reset?token=${token}`, row.email, opts.onResetLink);
      audit(row, "auth.reset_requested", "user:" + row.id, null, ctx.ip);
    }
    return { status: 200, body: { ok: true } };   // same answer whether or not the account exists
  });

  route("POST", "/api/auth/reset", async (ctx) => {
    const v = validate(ctx.body, ["token", "password"]);
    if (v.errors) return { status: 400, body: { error: "validation", fields: v.errors } };
    const th = sec.sha256(v.value.token);
    const r = db.prepare("SELECT user_id, expires_at, used FROM password_resets WHERE token_hash = ?").get(th);
    if (!r || r.used || r.expires_at <= new Date().toISOString()) throw new HttpError(400, "invalid_token");
    db.exec("BEGIN");
    try {
      db.prepare("UPDATE users SET password_hash = ?, password_changed_at = ?, email_verified = 1 WHERE id = ?").run(sec.hashPassword(v.value.password), new Date().toISOString().slice(0, 19).replace("T", " "), r.user_id);   // a working reset link proves the mailbox is theirs
      db.prepare("UPDATE password_resets SET used = 1 WHERE token_hash = ?").run(th);
      db.prepare("DELETE FROM sessions WHERE user_id = ?").run(r.user_id);   // sign out everywhere
      db.exec("COMMIT");
    } catch (e) { db.exec("ROLLBACK"); throw e; }
    audit(null, "auth.password_reset", "user:" + r.user_id, null, ctx.ip);
    svc.securityAlert(db.prepare("SELECT * FROM users WHERE id=?").get(r.user_id), "password_changed");
    return { status: 200, body: { ok: true } };
  });

  const k = { route, db, audit, requireUser, requireRole, HttpError, sec, log, uploadDir: opts.uploadDir || cfg.uploadDir, svc, opts, categories, isPublic: svc.isPublic, notify: svc.notify };
  require("./studio").register(k);
  require("./catalog").register(k);
  const wf = require("./workflow").register(k);
  require("./accounts").register(k);
  require("./admin").register(Object.assign({ wf }, k));
  require("./discovery").register(k);

  /* ---------- static files (dist/) ---------- */
  function serveStatic(req, res, pathname) {
    let rel = decodeURIComponent(pathname);
    if (rel.endsWith("/")) rel += "index.html";
    const file = path.normalize(path.join(staticDir, rel));
    if (!file.startsWith(path.resolve(staticDir) + path.sep) && file !== path.resolve(staticDir)) { res.writeHead(403); return res.end(); }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404, { "Content-Type": "text/plain" }); return res.end("Not found"); }
      res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Content-Length": st.size });
      if (req.method === "HEAD") return res.end();
      fs.createReadStream(file).pipe(res);
    });
  }

  /* ---------- main handler ---------- */
  async function handler(req, res) {
    const started = Date.now();
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    if (cfg.cookieSecure) res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");   // only when served over HTTPS (COOKIE_SECURE=true)
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://i.ytimg.com; frame-src https://www.youtube-nocookie.com https://drive.google.com https://player.vimeo.com; frame-ancestors 'none'");
    const url = new URL(req.url, "http://x");
    try {
      if (url.pathname.startsWith("/api/")) {
        const mutating = !["GET", "HEAD", "OPTIONS"].includes(req.method);
        if (mutating && req.headers["x-requested-with"] !== "pitara") throw new HttpError(403, "csrf");   // CSRF guard: custom header can't be sent cross-site without CORS (we send none)
        const r = routes.find((x) => x.method === req.method && x.re.test(url.pathname));
        if (!r) throw new HttpError(404, "not_found");
        const ctx = { req, res, ip: ipOf(req), user: currentUser(req), params: r.re.exec(url.pathname).groups || {}, body: null };
        ctx.query = url.searchParams;
        if (mutating && !r.raw) ctx.body = await readJson(req);
        const out = await r.fn(ctx);
        if (!out.handled) send(res, out.status, out.body);
      } else if (req.method === "GET" || req.method === "HEAD") {
        serveStatic(req, res, url.pathname);
      } else { res.writeHead(405); res.end(); }
    } catch (e) {
      if (e instanceof HttpError) send(res, e.status, { error: e.code });
      else { log("error", "unhandled", { path: url.pathname, err: String(e && e.stack || e) }); send(res, 500, { error: "server_error" }); }
    }
    if (url.pathname.startsWith("/api/")) log("info", "req", { m: req.method, p: url.pathname, s: res.statusCode, ms: Date.now() - started });
  }

  const server = http.createServer(handler);
  return { server, db, close: () => new Promise((r) => server.close(() => { db.close(); r(); })) };
}
module.exports = { createApp, log };
