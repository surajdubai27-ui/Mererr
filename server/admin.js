"use strict";
/* Admin / moderator tools. Permission model (enforced here, on the server):
   admin      — everything: users and roles, categories, verification decisions, takedowns, publish/unpublish, audit log.
   moderator  — content only: the review queue (their own claimed tasks), internal notes, report handling, review removal.
                Never user/role management, never publishing, never verified badges. */
const { validate } = require("./validate");
const { str, bad, now } = require("./util");

function register(k) {
  const { route, db, audit, requireRole, HttpError, svc, wf } = k;
  const staff = (ctx) => requireRole(ctx, ["admin", "moderator"]);
  const like = (s) => "%" + s.replace(/[\\%_]/g, "\\$&") + "%";
  const pageOf = (ctx, def) => { const limit = Math.min(Math.max(Number(ctx.query.get("limit")) || def, 1), 200), offset = Math.max(Number(ctx.query.get("offset")) || 0, 0); return { limit, offset }; };

  /* ---------- users (admin only) ---------- */
  route("GET", "/api/admin/users", async (ctx) => {
    requireRole(ctx, ["admin"]);
    const { limit, offset } = pageOf(ctx, 50), where = [], args = [];
    const qtext = (ctx.query.get("q") || "").trim().slice(0, 60).toLowerCase();
    if (qtext) { where.push("(LOWER(email) LIKE ? ESCAPE '\\' OR LOWER(name) LIKE ? ESCAPE '\\')"); args.push(like(qtext), like(qtext)); }
    if (["admin", "moderator", "developer", "user"].includes(ctx.query.get("role"))) { where.push("role=?"); args.push(ctx.query.get("role")); }
    if (["active", "suspended"].includes(ctx.query.get("status"))) { where.push("status=?"); args.push(ctx.query.get("status")); }
    const w = where.length ? " WHERE " + where.join(" AND ") : "";
    const total = db.prepare("SELECT COUNT(*) c FROM users" + w).get(...args).c;
    const users = db.prepare("SELECT id,email,name,role,status,email_verified emailVerified,created_at FROM users" + w + " ORDER BY id LIMIT ? OFFSET ?").all(...args, limit, offset).map((u) => Object.assign(u, { emailVerified: !!u.emailVerified }));
    return { status: 200, body: { users, total } };
  });

  route("PATCH", "/api/admin/users/:id", async (ctx) => {
    const actor = requireRole(ctx, ["admin"]);              // role changes are admin-only
    const id = Number(ctx.params.id);
    const target = Number.isInteger(id) ? db.prepare("SELECT * FROM users WHERE id = ?").get(id) : null;
    if (!target) throw new HttpError(404, "not_found");
    const fields = ["role", "status"].filter((f) => ctx.body && ctx.body[f] !== undefined);
    if (!fields.length) return { status: 400, body: { error: "validation", fields: { role: "required" } } };
    const v = validate(ctx.body, fields);
    if (v.errors) return { status: 400, body: { error: "validation", fields: v.errors } };
    if (v.value.status === "suspended" && id === actor.id) throw new HttpError(409, "self_suspend");
    const demotes = (v.value.role && v.value.role !== "admin" && target.role === "admin") || (v.value.status === "suspended" && target.role === "admin");
    if (demotes) {
      const admins = db.prepare("SELECT COUNT(*) c FROM users WHERE role='admin' AND status='active'").get().c;
      if (admins <= 1) throw new HttpError(409, "last_admin");   // never lock everyone out (single-threaded + synchronous DB, so two admins cannot race past this check)
    }
    if (v.value.role) db.prepare("UPDATE users SET role = ? WHERE id = ?").run(v.value.role, id);
    if (v.value.status) db.prepare("UPDATE users SET status = ? WHERE id = ?").run(v.value.status, id);
    if (v.value.status === "suspended") db.prepare("DELETE FROM sessions WHERE user_id = ?").run(id);
    if (v.value.role && v.value.role !== target.role) svc.securityAlert(target, "role_changed", { role: v.value.role });
    audit(actor, "admin.user_update", "user:" + id, Object.assign({ from: { role: target.role, status: target.status } }, v.value), ctx.ip);
    return { status: 200, body: { user: db.prepare("SELECT id,email,name,role,status,created_at FROM users WHERE id=?").get(id) } };
  });

  /* ---------- audit log (admin only) ---------- */
  route("GET", "/api/admin/audit", async (ctx) => {
    requireRole(ctx, ["admin"]);
    const limit = Math.min(Math.max(Number(ctx.query.get("limit")) || 50, 1), 200), before = Number(ctx.query.get("before")) || 0;
    const where = [], args = [];
    if (before) { where.push("l.id<?"); args.push(before); }
    const qtext = (ctx.query.get("q") || "").trim().slice(0, 60).toLowerCase();
    if (qtext) { where.push("(LOWER(l.action) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(l.target,'')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(u.email,'')) LIKE ? ESCAPE '\\')"); args.push(like(qtext), like(qtext), like(qtext)); }
    const rows = db.prepare("SELECT l.id,l.actor_id,u.email actorEmail,l.action,l.target,l.detail,l.ip,l.created_at FROM audit_logs l LEFT JOIN users u ON u.id=l.actor_id" + (where.length ? " WHERE " + where.join(" AND ") : "") + " ORDER BY l.id DESC LIMIT ?").all(...args, limit + 1);
    const more = rows.length > limit; if (more) rows.pop();
    return { status: 200, body: { logs: rows, hasMore: more } };
  });

  /* ---------- categories ---------- */
  const catRow = (c, counts) => ({ slug: c.slug, builtin: !!c.builtin, active: !!c.active, position: c.position, labels: c.builtin ? null : { en: c.label_en, hi: c.label_hi || c.label_en, hinglish: c.label_hinglish || c.label_en }, apps: counts ? (counts[c.slug] || 0) : undefined });
  route("GET", "/api/categories", async () => ({ status: 200, body: { categories: db.prepare("SELECT * FROM categories WHERE active=1 ORDER BY position,slug").all().map((c) => catRow(c)) } }));
  route("GET", "/api/admin/categories", async (ctx) => {
    requireRole(ctx, ["admin"]);
    const counts = Object.fromEntries(db.prepare("SELECT category, COUNT(*) n FROM apps GROUP BY category").all().map((r) => [r.category, r.n]));
    return { status: 200, body: { categories: db.prepare("SELECT * FROM categories ORDER BY position,slug").all().map((c) => catRow(c, counts)) } };
  });
  function catLabels(b, req) {
    const out = {}, errors = {};
    for (const [f, col] of [["labelEn", "label_en"], ["labelHi", "label_hi"], ["labelHinglish", "label_hinglish"]]) {
      if (b[f] === undefined && !(req && f === "labelEn")) continue;
      const s = b[f] === "" || b[f] == null ? (f === "labelEn" ? undefined : null) : str(b[f], 1, 40);
      if (s === undefined) errors[f] = "invalid"; else out[col] = s;
    }
    return { out, errors };
  }
  route("POST", "/api/admin/categories", async (ctx) => {
    const actor = requireRole(ctx, ["admin"]), slug = typeof ctx.body.slug === "string" ? ctx.body.slug.trim().toLowerCase() : "";
    const l = catLabels(ctx.body, true), errors = l.errors;
    if (!/^[a-z][a-z0-9-]{1,23}$/.test(slug)) errors.slug = "invalid";
    if (Object.keys(errors).length) return bad(errors);
    if (db.prepare("SELECT 1 FROM categories WHERE slug=?").get(slug)) return { status: 409, body: { error: "validation", fields: { slug: "taken" } } };
    const pos = db.prepare("SELECT COALESCE(MAX(position),0)+1 p FROM categories").get().p;
    db.prepare("INSERT INTO categories(slug,label_en,label_hi,label_hinglish,position,active,builtin) VALUES (?,?,?,?,?,1,0)").run(slug, l.out.label_en, l.out.label_hi || null, l.out.label_hinglish || null, pos);
    audit(actor, "admin.category_create", "category:" + slug, null, ctx.ip);
    return { status: 201, body: { category: catRow(db.prepare("SELECT * FROM categories WHERE slug=?").get(slug)) } };
  });
  route("PATCH", "/api/admin/categories/:slug", async (ctx) => {
    const actor = requireRole(ctx, ["admin"]), c = db.prepare("SELECT * FROM categories WHERE slug=?").get(ctx.params.slug);
    if (!c) throw new HttpError(404, "not_found");
    const l = catLabels(ctx.body, false), errors = l.errors, sets = {};
    if (c.builtin && Object.keys(l.out).length) errors.labelEn = "builtin";   // built-in names come from the translated UI
    if (ctx.body.active !== undefined) { if (typeof ctx.body.active !== "boolean") errors.active = "invalid"; else sets.active = ctx.body.active ? 1 : 0; }
    if (ctx.body.position !== undefined) { if (!Number.isInteger(ctx.body.position) || ctx.body.position < 0 || ctx.body.position > 999) errors.position = "invalid"; else sets.position = ctx.body.position; }
    Object.assign(sets, l.out);
    if (Object.keys(errors).length) return bad(errors);
    if (!Object.keys(sets).length) return bad({ active: "required" });
    if (sets.active === 0 && db.prepare("SELECT COUNT(*) n FROM categories WHERE active=1 AND slug<>?").get(c.slug).n === 0) throw new HttpError(409, "last_category");
    const cols = Object.keys(sets);
    db.prepare(`UPDATE categories SET ${cols.map((x) => x + "=?").join(",")} WHERE slug=?`).run(...cols.map((x) => sets[x]), c.slug);
    audit(actor, "admin.category_update", "category:" + c.slug, sets, ctx.ip);
    return { status: 200, body: { category: catRow(db.prepare("SELECT * FROM categories WHERE slug=?").get(c.slug)) } };
  });
  route("DELETE", "/api/admin/categories/:slug", async (ctx) => {
    const actor = requireRole(ctx, ["admin"]), c = db.prepare("SELECT * FROM categories WHERE slug=?").get(ctx.params.slug);
    if (!c) throw new HttpError(404, "not_found");
    if (c.builtin) throw new HttpError(409, "builtin");
    if (db.prepare("SELECT 1 FROM apps WHERE category=?").get(c.slug)) throw new HttpError(409, "in_use");   // deactivate instead
    db.prepare("DELETE FROM categories WHERE slug=?").run(c.slug);
    audit(actor, "admin.category_delete", "category:" + c.slug, null, ctx.ip);
    return { status: 200, body: { ok: true } };
  });

  /* ---------- apps: list, metadata, takedown/restore, verified badge, removal ---------- */
  route("GET", "/api/admin/apps", async (ctx) => {
    staff(ctx);
    const { limit, offset } = pageOf(ctx, 50), where = [], args = [];
    const qtext = (ctx.query.get("q") || "").trim().slice(0, 60).toLowerCase();
    if (qtext) { where.push("(LOWER(a.name) LIKE ? ESCAPE '\\' OR LOWER(a.slug) LIKE ? ESCAPE '\\')"); args.push(like(qtext), like(qtext)); }
    if (["draft", "pending", "approved", "rejected", "suspended"].includes(ctx.query.get("status"))) { where.push("a.status=?"); args.push(ctx.query.get("status")); }
    const w = where.length ? " WHERE " + where.join(" AND ") : "";
    const total = db.prepare("SELECT COUNT(*) c FROM apps a" + w).get(...args).c;
    const apps = db.prepare("SELECT a.id,a.slug,a.name,a.category,a.status,a.verified_app verified,a.takedown_reason takedownReason,a.updated_at updatedAt,COALESCE(p.display_name,u.name) developer FROM apps a JOIN users u ON u.id=a.developer_id LEFT JOIN developer_profiles p ON p.user_id=a.developer_id" + w + " ORDER BY a.id DESC LIMIT ? OFFSET ?").all(...args, limit, offset);
    for (const a of apps) { a.verified = !!a.verified; a.versions = db.prepare("SELECT id,version,stage,downloads FROM app_versions WHERE app_id=? ORDER BY id DESC").all(a.id); }
    return { status: 200, body: { apps, total } };
  });

  route("PATCH", "/api/admin/apps/:id", async (ctx) => {   // verified-app badge / takedown / metadata edit: admin only
    const actor = requireRole(ctx, ["admin"]);
    const a = db.prepare("SELECT * FROM apps WHERE id=?").get(Number(ctx.params.id));
    if (!a) throw new HttpError(404, "not_found");
    const b = ctx.body, out = {};
    if (b.verified !== undefined && typeof b.verified !== "boolean") return bad({ verified: "invalid" });
    if (b.status !== undefined && !["approved", "suspended"].includes(b.status)) return bad({ status: "invalid" });
    const reason = b.reason == null ? "" : str(b.reason, 0, 500);
    if (reason === undefined) return bad({ reason: "invalid" });
    if (b.status === "suspended" && reason.length < 3) return bad({ reason: "required" });   // a takedown always carries a reason the developer can see
    const metaKeys = ["name", "shortDesc", "description", "category", "descLang", "tags", "features"].filter((f) => b[f] !== undefined);
    const meta = wf.parseMeta(b, true);
    if (Object.keys(meta.errors).length) return bad(meta.errors);
    if (b.verified === undefined && b.status === undefined && !metaKeys.length) return bad({ verified: "required" });
    if (b.verified !== undefined) { db.prepare("UPDATE apps SET verified_app=? WHERE id=?").run(b.verified ? 1 : 0, a.id); out.verified = b.verified; }
    if (b.status === "suspended") { db.prepare("UPDATE apps SET status='suspended', takedown_reason=?, updated_at=? WHERE id=?").run(reason, now(), a.id); out.status = "suspended"; out.reason = reason; svc.notify(a.developer_id, "app.suspended", { name: a.name, reason }); }
    if (b.status === "approved") {
      const live = db.prepare("SELECT 1 FROM app_versions WHERE app_id=? AND status='approved'").get(a.id);
      db.prepare("UPDATE apps SET status=?, takedown_reason=NULL, updated_at=? WHERE id=?").run(live ? "approved" : "pending", now(), a.id); out.status = "approved";
      if (a.status === "suspended") svc.notify(a.developer_id, "app.restored", { name: a.name });
    }
    if (metaKeys.length) { wf.applyMeta(a.id, meta.out); out.fields = metaKeys; svc.notify(a.developer_id, "app.edited", { name: a.name }); }
    audit(actor, "admin.app_update", "app:" + a.id, out, ctx.ip);
    return { status: 200, body: { ok: true } };
  });

  route("DELETE", "/api/admin/apps/:id", async (ctx) => {   // permanent removal; files are deleted too
    const actor = requireRole(ctx, ["admin"]);
    const a = db.prepare("SELECT * FROM apps WHERE id=?").get(Number(ctx.params.id));
    if (!a) throw new HttpError(404, "not_found");
    const reason = str(ctx.body.reason, 3, 500);
    if (!reason) return bad({ reason: "required" });
    svc.notify(a.developer_id, "app.removed", { name: a.name, reason });
    wf.removeAppFiles(a.id);
    db.prepare("DELETE FROM apps WHERE id=?").run(a.id);
    audit(actor, "admin.app_remove", "app:" + a.id, { slug: a.slug, name: a.name, reason }, ctx.ip);
    return { status: 200, body: { ok: true } };
  });

  /* ---------- developer verification (admin only: only admins assign verified badges) ---------- */
  route("GET", "/api/admin/verifications", async (ctx) => {
    requireRole(ctx, ["admin"]);
    const st = ["pending", "approved", "rejected"].includes(ctx.query.get("status")) ? ctx.query.get("status") : null;
    const rows = db.prepare("SELECT v.id,v.user_id userId,v.kind,v.legal_name legalName,v.website,v.evidence,v.proof_code proofCode,v.status,v.decision_note decisionNote,v.created_at createdAt,v.reviewed_at reviewedAt,u.email,u.name FROM developer_verifications v JOIN users u ON u.id=v.user_id" + (st ? " WHERE v.status=?" : "") + " ORDER BY (v.status='pending') DESC, v.id DESC LIMIT 100").all(...(st ? [st] : []));
    return { status: 200, body: { verifications: rows } };
  });
  route("POST", "/api/admin/verifications/:id/decision", async (ctx) => {
    const actor = requireRole(ctx, ["admin"]);
    const r = db.prepare("SELECT * FROM developer_verifications WHERE id=?").get(Number(ctx.params.id));
    if (!r) throw new HttpError(404, "not_found");
    const d = ctx.body.decision, note = ctx.body.note == null ? "" : str(ctx.body.note, 0, 500);
    if (!["approve", "reject"].includes(d)) return bad({ decision: "invalid" });
    if (note === undefined) return bad({ note: "invalid" });
    if (d === "reject" && note.length < 3) return bad({ note: "required" });
    if (r.status !== "pending") throw new HttpError(409, "already_decided");
    db.exec("BEGIN");
    try {
      db.prepare("UPDATE developer_verifications SET status=?, decision_note=?, reviewed_by=?, reviewed_at=datetime('now') WHERE id=?").run(d === "approve" ? "approved" : "rejected", note || null, actor.id, r.id);
      if (d === "approve") db.prepare("INSERT INTO developer_profiles(user_id,display_name,website,verified) VALUES (?,?,?,1) ON CONFLICT(user_id) DO UPDATE SET verified=1").run(r.user_id, r.legal_name, r.website || null);
      db.exec("COMMIT");
    } catch (e) { db.exec("ROLLBACK"); throw e; }
    svc.notify(r.user_id, d === "approve" ? "dev.verification_approved" : "dev.verification_rejected", { reason: note });
    audit(actor, "admin.verification_" + d, "user:" + r.user_id, { request: r.id, note }, ctx.ip);
    return { status: 200, body: { ok: true } };
  });
  route("PATCH", "/api/admin/developers/:id", async (ctx) => {   // grant or revoke the verified badge directly: admin only
    const actor = requireRole(ctx, ["admin"]);
    if (typeof ctx.body.verified !== "boolean") return bad({ verified: "invalid" });
    const id = Number(ctx.params.id);
    if (!db.prepare("SELECT 1 FROM developer_profiles WHERE user_id=?").get(id)) throw new HttpError(404, "not_found");
    db.prepare("UPDATE developer_profiles SET verified=? WHERE user_id=?").run(ctx.body.verified ? 1 : 0, id);
    if (!ctx.body.verified) svc.notify(id, "dev.verification_revoked", {});
    audit(actor, "admin.developer_verify", "user:" + id, { verified: ctx.body.verified }, ctx.ip);
    return { status: 200, body: { ok: true } };
  });

  /* ---------- review reports + removal of spam/abuse (admin and moderator) ---------- */
  route("GET", "/api/admin/review-reports", async (ctx) => {
    staff(ctx);
    return { status: 200, body: { reports: db.prepare("SELECT rr.id, rr.reason, rr.note, rr.status, rr.created_at createdAt, r.id reviewId, r.rating, r.body, r.status reviewStatus, u.name reviewer, a.slug, a.name appName FROM review_reports rr JOIN reviews r ON r.id=rr.review_id JOIN users u ON u.id=r.user_id JOIN apps a ON a.id=r.app_id ORDER BY (rr.status='open') DESC, rr.id DESC LIMIT 200").all() } };
  });
  route("PATCH", "/api/admin/review-reports/:id", async (ctx) => {
    const actor = staff(ctx);
    if (!["resolved", "dismissed"].includes(ctx.body.status)) return bad({ status: "invalid" });
    const r = db.prepare("UPDATE review_reports SET status=? WHERE id=?").run(ctx.body.status, Number(ctx.params.id));
    if (!r.changes) throw new HttpError(404, "not_found");
    audit(actor, "mod.review_report_" + ctx.body.status, "review_report:" + ctx.params.id, null, ctx.ip);
    return { status: 200, body: { ok: true } };
  });
  route("POST", "/api/admin/reviews/:id/remove", async (ctx) => {
    const actor = staff(ctx), reason = str(ctx.body.reason, 3, 300);
    if (!reason) return bad({ reason: "required" });
    const r = db.prepare("SELECT r.*, a.name app_name FROM reviews r JOIN apps a ON a.id=r.app_id WHERE r.id=?").get(Number(ctx.params.id));
    if (!r) throw new HttpError(404, "not_found");
    if (r.status === "removed") throw new HttpError(409, "already_removed");
    db.prepare("UPDATE reviews SET status='removed', removed_reason=? WHERE id=?").run(reason, r.id);
    db.prepare("UPDATE review_reports SET status='resolved' WHERE review_id=? AND status='open'").run(r.id);
    svc.notify(r.user_id, "review.removed", { name: r.app_name, reason });
    audit(actor, "mod.review_remove", "review:" + r.id, { reason }, ctx.ip);
    return { status: 200, body: { ok: true } };
  });
}
module.exports = { register };
