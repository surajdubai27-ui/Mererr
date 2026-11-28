"use strict";
/* Account features: /api/me, e-mail verification and change, password change, public profile + privacy,
   named collections, notification preferences and history, developer verification requests. */
const crypto = require("crypto");
const cfg = require("./config");
const sec = require("./security");
const { validate } = require("./validate");
const { str, bad, now } = require("./util");

const HANDLE_RE = /^[a-z0-9_]{3,24}$/;
const LANGS = ["en", "hi", "hinglish"];
const PREF_CATEGORIES = ["submissions", "wishlist", "verification", "community"];
const SHOW = ["bio", "reviews", "collections", "apps", "joined"];

function register(k) {
  const { route, db, audit, requireUser, requireRole, HttpError, svc, opts, isPublic } = k;
  const pwLimit = sec.rateLimiter(5, 15 * 60 * 1000), mailLimit = sec.rateLimiter(3, 60 * 60 * 1000), emailChangeLimit = sec.rateLimiter(5, 60 * 60 * 1000);
  const hourFromNow = (h) => new Date(Date.now() + h * 3600000).toISOString();
  const currentTokenHash = (ctx) => { const m = /(?:^|;\s*)pitara_sid=([^;]+)/.exec(ctx.req.headers.cookie || ""); return m ? sec.sha256(decodeURIComponent(m[1])) : null; };

  /* ---------- verification e-mail ---------- */
  function issueVerification(user) {
    db.prepare("UPDATE email_tokens SET used=1 WHERE user_id=? AND kind='verify' AND used=0").run(user.id);
    const token = sec.newToken();
    db.prepare("INSERT INTO email_tokens(token_hash,user_id,kind,expires_at) VALUES (?,?,'verify',?)").run(sec.sha256(token), user.id, hourFromNow(24));
    const link = `${cfg.siteUrl}/#/verify?token=${token}`;
    svc.deliverLink("verify", user, link, user.email, opts.onVerifyLink);
  }
  svc.issueVerification = issueVerification;

  route("POST", "/api/auth/verify", async (ctx) => {
    const v = validate(ctx.body, ["token"]);
    if (v.errors) return { status: 400, body: { error: "validation", fields: v.errors } };
    const th = sec.sha256(v.value.token);
    const r = db.prepare("SELECT user_id, expires_at, used FROM email_tokens WHERE token_hash=? AND kind='verify'").get(th);
    if (!r || r.used || r.expires_at <= new Date().toISOString()) throw new HttpError(400, "invalid_token");
    db.prepare("UPDATE email_tokens SET used=1 WHERE token_hash=?").run(th);
    db.prepare("UPDATE users SET email_verified=1 WHERE id=?").run(r.user_id);
    audit(null, "auth.email_verified", "user:" + r.user_id, null, ctx.ip);
    return { status: 200, body: { ok: true } };
  });

  route("POST", "/api/me/verify/resend", async (ctx) => {
    const u = requireUser(ctx);
    if (u.email_verified) return { status: 200, body: { ok: true, alreadyVerified: true } };
    if (!mailLimit("verify|" + u.id)) throw new HttpError(429, "rate_limited");
    issueVerification(u);
    return { status: 200, body: { ok: true, alreadyVerified: false, emailEnabled: svc.mailer.configured } };
  });

  /* ---------- me ---------- */
  route("GET", "/api/me", async (ctx) => {
    const u = requireUser(ctx);
    const pr = db.prepare("SELECT handle, is_public isPublic FROM profiles WHERE user_id=?").get(u.id);
    return { status: 200, body: { user: Object.assign(svc.publicUser(u), { createdAt: u.created_at, profileHandle: pr && pr.handle || null, profilePublic: !!(pr && pr.isPublic) }) } };
  });
  route("PATCH", "/api/me", async (ctx) => {
    const u = requireUser(ctx), errors = {}, sets = [], args = [];
    if (ctx.body.name !== undefined) { const v = validate(ctx.body, ["name"]); if (v.errors) errors.name = "invalid"; else { sets.push("name=?"); args.push(v.value.name); } }
    if (ctx.body.lang !== undefined) { if (!LANGS.includes(ctx.body.lang)) errors.lang = "invalid"; else { sets.push("lang=?"); args.push(ctx.body.lang); } }
    if (Object.keys(errors).length) return bad(errors);
    if (!sets.length) return bad({ name: "required" });
    db.prepare(`UPDATE users SET ${sets.join(",")} WHERE id=?`).run(...args, u.id);
    return { status: 200, body: { user: svc.publicUser(db.prepare("SELECT * FROM users WHERE id=?").get(u.id)) } };
  });

  /* ---------- password change (needs the current password; rate-limited; signs out other devices; security alert) ---------- */
  route("POST", "/api/me/password", async (ctx) => {
    const u = requireUser(ctx);
    if (!pwLimit("pw|" + u.id)) throw new HttpError(429, "rate_limited");
    const cur = typeof ctx.body.currentPassword === "string" ? ctx.body.currentPassword : "";
    const v = validate({ password: ctx.body.newPassword }, ["password"]);
    if (v.errors) return bad({ newPassword: v.errors.password });
    const row = db.prepare("SELECT * FROM users WHERE id=?").get(u.id);
    if (!cur || !sec.verifyPassword(cur, row.password_hash)) { audit(u, "auth.password_change_failed", "user:" + u.id, null, ctx.ip); throw new HttpError(403, "wrong_password"); }
    if (cur === v.value.password) return bad({ newPassword: "same_as_current" });
    db.prepare("UPDATE users SET password_hash=?, password_changed_at=? WHERE id=?").run(sec.hashPassword(v.value.password), now(), u.id);
    const keep = currentTokenHash(ctx);
    db.prepare("DELETE FROM sessions WHERE user_id=? AND token_hash<>?").run(u.id, keep || "");   // other devices are signed out
    audit(u, "auth.password_change", "user:" + u.id, null, ctx.ip);
    svc.securityAlert(row, "password_changed");
    return { status: 200, body: { ok: true } };
  });
  route("POST", "/api/me/sessions/revoke-others", async (ctx) => {
    const u = requireUser(ctx);
    const r = db.prepare("DELETE FROM sessions WHERE user_id=? AND token_hash<>?").run(u.id, currentTokenHash(ctx) || "");
    audit(u, "auth.sessions_revoked", "user:" + u.id, { count: r.changes }, ctx.ip);
    return { status: 200, body: { revoked: r.changes } };
  });

  /* ---------- e-mail change: confirmed via a link sent to the NEW address; the OLD address gets an alert ---------- */
  route("POST", "/api/me/email", async (ctx) => {
    const u = requireUser(ctx);
    if (!emailChangeLimit("email|" + u.id)) throw new HttpError(429, "rate_limited");
    const v = validate({ email: ctx.body.newEmail }, ["email"]);
    if (v.errors) return bad({ newEmail: v.errors.email });
    const row = db.prepare("SELECT * FROM users WHERE id=?").get(u.id);
    if (!ctx.body.password || !sec.verifyPassword(String(ctx.body.password), row.password_hash)) throw new HttpError(403, "wrong_password");
    if (v.value.email === row.email) return bad({ newEmail: "same_as_current" });
    if (db.prepare("SELECT 1 FROM users WHERE email=?").get(v.value.email)) return { status: 409, body: { error: "validation", fields: { newEmail: "taken" } } };
    db.prepare("UPDATE email_tokens SET used=1 WHERE user_id=? AND kind='change' AND used=0").run(u.id);
    const token = sec.newToken();
    db.prepare("INSERT INTO email_tokens(token_hash,user_id,kind,new_email,expires_at) VALUES (?,?,'change',?,?)").run(sec.sha256(token), u.id, v.value.email, hourFromNow(24));
    svc.deliverLink("email_change", row, `${cfg.siteUrl}/#/confirm-email?token=${token}`, v.value.email, opts.onVerifyLink, { email: v.value.email });
    audit(u, "auth.email_change_requested", "user:" + u.id, null, ctx.ip);
    return { status: 200, body: { ok: true, emailEnabled: svc.mailer.configured } };
  });
  route("POST", "/api/auth/confirm-email", async (ctx) => {
    const v = validate(ctx.body, ["token"]);
    if (v.errors) return { status: 400, body: { error: "validation", fields: v.errors } };
    const th = sec.sha256(v.value.token);
    const r = db.prepare("SELECT user_id, new_email, expires_at, used FROM email_tokens WHERE token_hash=? AND kind='change'").get(th);
    if (!r || r.used || r.expires_at <= new Date().toISOString()) throw new HttpError(400, "invalid_token");
    if (db.prepare("SELECT 1 FROM users WHERE email=? AND id<>?").get(r.new_email, r.user_id)) throw new HttpError(409, "email_taken");
    const old = db.prepare("SELECT * FROM users WHERE id=?").get(r.user_id);
    db.exec("BEGIN");
    try {
      db.prepare("UPDATE email_tokens SET used=1 WHERE token_hash=?").run(th);
      db.prepare("UPDATE users SET email=?, email_verified=1 WHERE id=?").run(r.new_email, r.user_id);
      db.exec("COMMIT");
    } catch (e) { db.exec("ROLLBACK"); throw e; }
    svc.securityAlert(old, "email_changed", { email: r.new_email }, old.email);   // the OLD address is told, so a hijacked change is noticed
    audit(null, "auth.email_changed", "user:" + r.user_id, null, ctx.ip);
    return { status: 200, body: { ok: true } };
  });

  /* ---------- public profile + privacy (everything is private until the user opts in) ---------- */
  const profileOut = (p) => ({ handle: p.handle || null, displayName: p.display_name || "", bio: p.bio || "", isPublic: !!p.is_public, show: { bio: !!p.show_bio, reviews: !!p.show_reviews, collections: !!p.show_collections, apps: !!p.show_apps, joined: !!p.show_joined } });
  route("GET", "/api/me/profile", async (ctx) => {
    const u = requireUser(ctx);
    const p = db.prepare("SELECT * FROM profiles WHERE user_id=?").get(u.id) || { is_public: 0 };
    return { status: 200, body: { profile: profileOut(p), isDeveloper: u.role === "developer" || u.role === "admin" } };
  });
  route("PUT", "/api/me/profile", async (ctx) => {
    const u = requireUser(ctx), b = ctx.body, errors = {};
    const handle = b.handle == null || b.handle === "" ? null : String(b.handle).trim().toLowerCase();
    if (handle && !HANDLE_RE.test(handle)) errors.handle = "invalid";
    const display = b.displayName == null || b.displayName === "" ? "" : str(b.displayName, 1, 60);
    if (display === undefined) errors.displayName = "invalid";
    const bio = b.bio == null ? "" : str(b.bio, 0, 300);
    if (bio === undefined) errors.bio = "invalid";
    if (b.isPublic !== undefined && typeof b.isPublic !== "boolean") errors.isPublic = "invalid";
    const show = b.show && typeof b.show === "object" ? b.show : {};
    for (const s of SHOW) if (show[s] !== undefined && typeof show[s] !== "boolean") errors["show." + s] = "invalid";
    if (b.isPublic === true && !handle) errors.handle = "required";
    if (Object.keys(errors).length) return bad(errors);
    if (handle && db.prepare("SELECT 1 FROM profiles WHERE handle=? AND user_id<>?").get(handle, u.id)) return { status: 409, body: { error: "validation", fields: { handle: "taken" } } };
    const cur = db.prepare("SELECT * FROM profiles WHERE user_id=?").get(u.id) || {};
    const val = (name, col) => (show[name] !== undefined ? (show[name] ? 1 : 0) : cur[col] || 0);
    db.prepare(`INSERT INTO profiles(user_id,handle,display_name,bio,is_public,show_bio,show_reviews,show_collections,show_apps,show_joined,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,datetime('now'))
      ON CONFLICT(user_id) DO UPDATE SET handle=excluded.handle, display_name=excluded.display_name, bio=excluded.bio, is_public=excluded.is_public, show_bio=excluded.show_bio, show_reviews=excluded.show_reviews, show_collections=excluded.show_collections, show_apps=excluded.show_apps, show_joined=excluded.show_joined, updated_at=excluded.updated_at`)
      .run(u.id, handle, display, bio, b.isPublic !== undefined ? (b.isPublic ? 1 : 0) : cur.is_public || 0, val("bio", "show_bio"), val("reviews", "show_reviews"), val("collections", "show_collections"), val("apps", "show_apps"), val("joined", "show_joined"));
    return { status: 200, body: { profile: profileOut(db.prepare("SELECT * FROM profiles WHERE user_id=?").get(u.id)) } };
  });

  route("GET", "/api/profiles/:handle", async (ctx) => {
    const p = db.prepare("SELECT p.*, u.name, u.role, u.status, u.created_at, COALESCE(d.verified,0) dev_verified FROM profiles p JOIN users u ON u.id=p.user_id LEFT JOIN developer_profiles d ON d.user_id=p.user_id WHERE p.handle=?").get(String(ctx.params.handle).toLowerCase());
    if (!p || !p.is_public || p.status !== "active") throw new HttpError(404, "not_found");   // private and unknown profiles look identical
    const out = { handle: p.handle, displayName: p.display_name || p.name, shows: { bio: !!p.show_bio, reviews: !!p.show_reviews, collections: !!p.show_collections, apps: !!p.show_apps, joined: !!p.show_joined } };
    if (p.show_bio) out.bio = p.bio || "";
    if (p.show_joined) out.joined = p.created_at.slice(0, 10);
    const pubApp = (a) => ({ slug: a.slug, name: a.name, category: a.category, shortDescription: a.short_desc || "", icon: a.icon ? "/api/media/" + a.icon : null });
    const appSel = "SELECT a.*, (SELECT id FROM app_media m WHERE m.app_id=a.id AND m.kind='icon') icon FROM apps a";
    const visible = (a) => isPublic(a);
    if (p.show_reviews) out.reviews = db.prepare("SELECT r.rating, r.body, r.created_at createdAt, a.slug, a.name, a.status, a.id aid FROM reviews r JOIN apps a ON a.id=r.app_id WHERE r.user_id=? AND r.status='visible' ORDER BY r.id DESC LIMIT 30").all(p.user_id).filter((r) => visible({ id: r.aid, status: r.status })).map((r) => ({ rating: r.rating, body: r.body, createdAt: r.createdAt, slug: r.slug, name: r.name }));
    if (p.show_collections) out.collections = db.prepare("SELECT id,name,description FROM collections WHERE user_id=? AND is_public=1 ORDER BY id DESC LIMIT 20").all(p.user_id).map((c) => ({ name: c.name, description: c.description || "", apps: db.prepare(appSel + " JOIN collection_items i ON i.app_id=a.id WHERE i.collection_id=? ORDER BY i.added_at DESC").all(c.id).filter(visible).map(pubApp) }));
    if (p.show_apps && (p.role === "developer" || p.role === "admin")) { out.apps = db.prepare(appSel + " WHERE a.developer_id=? ORDER BY a.id DESC").all(p.user_id).filter(visible).map(pubApp); out.developerVerified = !!p.dev_verified; }
    return { status: 200, body: { profile: out } };
  });

  /* ---------- named collections ---------- */
  const collOut = (c) => ({ id: c.id, name: c.name, description: c.description || "", isPublic: !!c.is_public,
    items: db.prepare("SELECT a.id aid, a.slug, a.name, a.status FROM collection_items i JOIN apps a ON a.id=i.app_id WHERE i.collection_id=? ORDER BY i.added_at DESC").all(c.id).filter((a) => isPublic({ id: a.aid, status: a.status })).map((a) => ({ slug: a.slug, name: a.name })) });
  const ownColl = (ctx) => { const u = requireUser(ctx), c = db.prepare("SELECT * FROM collections WHERE id=? AND user_id=?").get(Number(ctx.params.id), u.id); if (!c) throw new HttpError(404, "not_found"); return c; };
  function parseColl(b, partial) {
    const out = {}, errors = {};
    if (!partial || b.name !== undefined) { const n = str(b.name, 1, 60); if (!n) errors.name = "invalid"; else out.name = n; }
    if (b.description !== undefined) { const d = b.description == null ? "" : str(b.description, 0, 200); if (d === undefined) errors.description = "invalid"; else out.description = d; }
    if (b.isPublic !== undefined) { if (typeof b.isPublic !== "boolean") errors.isPublic = "invalid"; else out.is_public = b.isPublic ? 1 : 0; }
    return { out, errors };
  }
  route("GET", "/api/me/collections", async (ctx) => {
    const u = requireUser(ctx);
    return { status: 200, body: { collections: db.prepare("SELECT * FROM collections WHERE user_id=? ORDER BY id DESC").all(u.id).map(collOut) } };
  });
  route("POST", "/api/me/collections", async (ctx) => {
    const u = requireUser(ctx), p = parseColl(ctx.body, false);
    if (Object.keys(p.errors).length) return bad(p.errors);
    if (db.prepare("SELECT COUNT(*) c FROM collections WHERE user_id=?").get(u.id).c >= 20) throw new HttpError(409, "too_many");
    const r = db.prepare("INSERT INTO collections(user_id,name,description,is_public) VALUES (?,?,?,?)").run(u.id, p.out.name, p.out.description || "", p.out.is_public || 0);
    return { status: 201, body: { collection: collOut(db.prepare("SELECT * FROM collections WHERE id=?").get(Number(r.lastInsertRowid))) } };
  });
  route("PATCH", "/api/me/collections/:id", async (ctx) => {
    const c = ownColl(ctx), p = parseColl(ctx.body, true);
    if (Object.keys(p.errors).length) return bad(p.errors);
    if (!Object.keys(p.out).length) return bad({ name: "required" });
    db.prepare("UPDATE collections SET name=?, description=?, is_public=?, updated_at=datetime('now') WHERE id=?").run(p.out.name !== undefined ? p.out.name : c.name, p.out.description !== undefined ? p.out.description : c.description, p.out.is_public !== undefined ? p.out.is_public : c.is_public, c.id);
    return { status: 200, body: { collection: collOut(db.prepare("SELECT * FROM collections WHERE id=?").get(c.id)) } };
  });
  route("DELETE", "/api/me/collections/:id", async (ctx) => { const c = ownColl(ctx); db.prepare("DELETE FROM collections WHERE id=?").run(c.id); return { status: 200, body: { ok: true } }; });
  route("PUT", "/api/me/collections/:id/items/:slug", async (ctx) => {
    const c = ownColl(ctx), a = db.prepare("SELECT * FROM apps WHERE slug=?").get(ctx.params.slug);
    if (!a || !isPublic(a)) throw new HttpError(404, "not_found");
    if (db.prepare("SELECT COUNT(*) n FROM collection_items WHERE collection_id=?").get(c.id).n >= 100) throw new HttpError(409, "too_many");
    db.prepare("INSERT OR IGNORE INTO collection_items(collection_id,app_id) VALUES (?,?)").run(c.id, a.id);
    db.prepare("UPDATE collections SET updated_at=datetime('now') WHERE id=?").run(c.id);
    return { status: 200, body: { collection: collOut(c) } };
  });
  route("DELETE", "/api/me/collections/:id/items/:slug", async (ctx) => {
    const c = ownColl(ctx), a = db.prepare("SELECT id FROM apps WHERE slug=?").get(ctx.params.slug);
    if (a) db.prepare("DELETE FROM collection_items WHERE collection_id=? AND app_id=?").run(c.id, a.id);
    return { status: 200, body: { collection: collOut(c) } };
  });

  /* ---------- notifications: history + preferences ---------- */
  route("GET", "/api/me/notifications", async (ctx) => {
    const u = requireUser(ctx);
    const limit = Math.min(Math.max(Number(ctx.query.get("limit")) || 30, 1), 100), before = Number(ctx.query.get("before")) || 0;
    const kind = ctx.query.get("kind");
    let sql = "SELECT id,kind,data,read,created_at createdAt FROM notifications WHERE user_id=?"; const args = [u.id];
    if (before) { sql += " AND id<?"; args.push(before); }
    if (kind && /^[a-z._]{1,40}$/.test(kind)) { sql += " AND (kind=? OR kind LIKE ?)"; args.push(kind, kind + ".%"); }
    if (ctx.query.get("unread") === "1") sql += " AND read=0";
    const rows = db.prepare(sql + " ORDER BY id DESC LIMIT ?").all(...args, limit + 1);
    const more = rows.length > limit; if (more) rows.pop();
    return { status: 200, body: { notifications: rows.map((r) => Object.assign(r, { data: JSON.parse(r.data || "{}"), read: !!r.read })), hasMore: more, unread: db.prepare("SELECT COUNT(*) c FROM notifications WHERE user_id=? AND read=0").get(u.id).c } };
  });
  route("POST", "/api/me/notifications/read", async (ctx) => {
    const u = requireUser(ctx);
    if (Array.isArray(ctx.body.ids)) { for (const id of ctx.body.ids.slice(0, 200)) if (Number.isInteger(id)) db.prepare("UPDATE notifications SET read=1 WHERE user_id=? AND id=?").run(u.id, id); }
    else db.prepare("UPDATE notifications SET read=1 WHERE user_id=?").run(u.id);
    return { status: 200, body: { ok: true } };
  });
  route("DELETE", "/api/me/notifications/:id", async (ctx) => {
    const u = requireUser(ctx);
    const r = db.prepare("DELETE FROM notifications WHERE user_id=? AND id=?").run(u.id, Number(ctx.params.id));
    if (!r.changes) throw new HttpError(404, "not_found");
    return { status: 200, body: { ok: true } };
  });
  route("DELETE", "/api/me/notifications", async (ctx) => {
    const u = requireUser(ctx);
    return { status: 200, body: { deleted: db.prepare("DELETE FROM notifications WHERE user_id=? AND read=1").run(u.id).changes } };   // clears READ items only
  });

  function prefsOf(userId) {
    const rows = db.prepare("SELECT category,in_app,email FROM notification_prefs WHERE user_id=?").all(userId), by = {};
    for (const r of rows) by[r.category] = r;
    return PREF_CATEGORIES.map((c) => ({ category: c, inApp: by[c] ? !!by[c].in_app : true, email: by[c] ? !!by[c].email : false }));
  }
  route("GET", "/api/me/notification-prefs", async (ctx) => {
    const u = requireUser(ctx);
    return { status: 200, body: { prefs: prefsOf(u.id), security: { inApp: true, email: true, locked: true }, emailEnabled: svc.mailer.configured } };
  });
  route("PUT", "/api/me/notification-prefs", async (ctx) => {
    const u = requireUser(ctx), p = ctx.body.prefs;
    if (!p || typeof p !== "object") return bad({ prefs: "invalid" });
    for (const c of Object.keys(p)) if (!PREF_CATEGORIES.includes(c) || typeof p[c] !== "object" || p[c] === null || ["inApp", "email"].some((f) => p[c][f] !== undefined && typeof p[c][f] !== "boolean")) return bad({ prefs: "invalid" });   // security alerts cannot be switched off
    const cur = Object.fromEntries(prefsOf(u.id).map((x) => [x.category, x]));
    for (const c of Object.keys(p)) {
      const inApp = p[c].inApp !== undefined ? p[c].inApp : cur[c].inApp, email = p[c].email !== undefined ? p[c].email : cur[c].email;
      db.prepare("INSERT INTO notification_prefs(user_id,category,in_app,email) VALUES (?,?,?,?) ON CONFLICT(user_id,category) DO UPDATE SET in_app=excluded.in_app, email=excluded.email").run(u.id, c, inApp ? 1 : 0, email ? 1 : 0);
    }
    return { status: 200, body: { prefs: prefsOf(u.id) } };
  });

  /* ---------- developer verification requests (decided by admins only; see admin.js) ---------- */
  route("GET", "/api/dev/verification", async (ctx) => {
    const u = requireRole(ctx, ["developer", "admin"]);
    const latest = db.prepare("SELECT id,kind,legal_name legalName,website,evidence,proof_code proofCode,status,decision_note decisionNote,created_at createdAt,reviewed_at reviewedAt FROM developer_verifications WHERE user_id=? ORDER BY id DESC LIMIT 1").get(u.id) || null;
    return { status: 200, body: { verified: !!(db.prepare("SELECT verified FROM developer_profiles WHERE user_id=?").get(u.id) || {}).verified, latest } };
  });
  route("POST", "/api/dev/verification", async (ctx) => {
    const u = requireRole(ctx, ["developer", "admin"]), b = ctx.body, errors = {};
    if (!["individual", "organization"].includes(b.kind)) errors.kind = "invalid";
    const legal = str(b.legalName, 2, 100); if (!legal) errors.legalName = "invalid";
    const site = b.website == null || b.website === "" ? "" : str(b.website, 8, 200); if (site === undefined || (site && !/^https:\/\/[^\s]+$/.test(site))) errors.website = "invalid";
    const ev = str(b.evidence, 20, 2000); if (!ev) errors.evidence = "invalid";
    if (Object.keys(errors).length) return bad(errors);
    if ((db.prepare("SELECT verified FROM developer_profiles WHERE user_id=?").get(u.id) || {}).verified) throw new HttpError(409, "already_verified");
    if (db.prepare("SELECT 1 FROM developer_verifications WHERE user_id=? AND status='pending'").get(u.id)) throw new HttpError(409, "pending_exists");
    const proof = "pitara-verify-" + crypto.randomBytes(8).toString("hex");
    const r = db.prepare("INSERT INTO developer_verifications(user_id,kind,legal_name,website,evidence,proof_code) VALUES (?,?,?,?,?,?)").run(u.id, b.kind, legal, site, ev, proof);
    audit(u, "dev.verification_request", "verification:" + r.lastInsertRowid, { kind: b.kind }, ctx.ip);
    return { status: 201, body: { request: { id: Number(r.lastInsertRowid), status: "pending", proofCode: proof } } };
  });

  /* public, non-secret server capabilities the UI needs to be honest about e-mail */
  route("GET", "/api/config", async () => ({ status: 200, body: { emailEnabled: svc.mailer.configured, requireVerifiedEmail: !!svc.requireVerifiedEmail } }));
}
module.exports = { register };
