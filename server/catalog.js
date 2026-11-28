"use strict";
/* Public catalogue, downloads, wishlist, reviews (edit/delete/report), user downloads and analytics.
   The developer workflow lives in workflow.js, accounts in accounts.js, admin tools in admin.js. */
const fs = require("fs");
const path = require("path");
const { str, bad } = require("./util");

const REASONS = ["misleading", "impersonation", "broken", "malware", "copyright", "other"];
const REVIEW_REASONS = ["spam", "abuse", "offtopic", "other"];

function register(k) {
  const { route, db, audit, requireUser, requireRole, HttpError, sec, log, uploadDir, isPublic, notify, categories } = k;

  const appBySlug = (slug) => db.prepare("SELECT a.*, COALESCE(p.display_name,u.name) dev_name, COALESCE(p.verified,0) dev_verified FROM apps a JOIN users u ON u.id=a.developer_id LEFT JOIN developer_profiles p ON p.user_id=a.developer_id WHERE a.slug=?").get(slug);
  const rating = (id) => db.prepare("SELECT ROUND(AVG(rating),1) avg, COUNT(*) n FROM reviews WHERE app_id=? AND status='visible'").get(id);
  const tagsOf = (id) => db.prepare("SELECT tag FROM app_tags WHERE app_id=? ORDER BY tag").all(id).map((r) => r.tag);
  const mediaUrl = (id) => "/api/media/" + id;
  function publicApp(a, full) {
    const r = rating(a.id);
    const latest = db.prepare("SELECT id,version,version_code versionCode,min_sdk minSdk,abis,platform,size,sha256,created_at FROM app_versions WHERE app_id=? AND status='approved' ORDER BY id DESC LIMIT 1").get(a.id);
    const ic = db.prepare("SELECT id FROM app_media WHERE app_id=? AND kind='icon'").get(a.id);
    const out = { slug: a.slug, name: a.name, category: a.category, description: a.description, shortDescription: a.short_desc || "", descLang: a.desc_lang, developer: a.dev_name, developerVerified: !!a.dev_verified, verified: !!a.verified_app, rating: r.avg, ratingCount: r.n, latest: latest || null, updatedAt: a.updated_at, icon: ic ? mediaUrl(ic.id) : null, tags: tagsOf(a.id) };
    if (full) {
      out.features = a.features ? JSON.parse(a.features) : [];
      out.screenshots = db.prepare("SELECT id,width,height FROM app_media WHERE app_id=? AND kind='screenshot' ORDER BY position,id").all(a.id).map((m) => ({ id: m.id, url: mediaUrl(m.id), width: m.width, height: m.height }));
    }
    return out;
  }

  k.publicApp = publicApp;   // shared with discovery.js

  /* ---------------- public catalogue ---------------- */
  route("GET", "/api/apps", async (ctx) => {
    const Q = ctx.query, qtext = (Q.get("q") || "").trim().slice(0, 60).toLowerCase();
    const cat = Q.get("cat"), esc = (x) => "%" + x.replace(/[\\%_]/g, "\\$&") + "%";
    let sql = "FROM apps a JOIN users u ON u.id=a.developer_id LEFT JOIN developer_profiles p ON p.user_id=a.developer_id WHERE a.status='approved' AND EXISTS (SELECT 1 FROM app_versions v WHERE v.app_id=a.id AND v.status='approved')";
    const args = [];
    if (cat && categories.has(cat)) { sql += " AND a.category=?"; args.push(cat); }
    if (Q.get("verified") === "1") sql += " AND a.verified_app=1";
    const tag = (Q.get("tag") || "").trim().toLowerCase().slice(0, 30);
    if (tag) { sql += " AND EXISTS (SELECT 1 FROM app_tags t WHERE t.app_id=a.id AND t.tag=?)"; args.push(tag); }
    const platform = Q.get("platform");
    if (platform && /^[a-z]{2,12}$/.test(platform)) { sql += " AND EXISTS (SELECT 1 FROM app_versions v WHERE v.app_id=a.id AND v.status='approved' AND v.platform=?)"; args.push(platform); }
    const sdk = Number(Q.get("minSdk"));   // device API level: only apps whose latest approved version runs on it
    if (Number.isInteger(sdk) && sdk >= 1 && sdk <= 40) { sql += " AND (SELECT v.min_sdk FROM app_versions v WHERE v.app_id=a.id AND v.status='approved' ORDER BY v.id DESC LIMIT 1) <= ?"; args.push(sdk); }
    const dev = (Q.get("dev") || "").trim().slice(0, 40).toLowerCase();
    if (dev) { sql += " AND LOWER(COALESCE(p.display_name,u.name)) LIKE ? ESCAPE '\\'"; args.push(esc(dev)); }
    if (qtext) {
      const l = esc(qtext);
      sql += " AND (LOWER(a.name) LIKE ? ESCAPE '\\' OR LOWER(a.description) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(a.short_desc,'')) LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM app_tags t WHERE t.app_id=a.id AND t.tag LIKE ? ESCAPE '\\'))";
      args.push(l, l, l, l);
    }
    const ORDER = { updated: "a.updated_at DESC", new: "a.created_at DESC", name: "LOWER(a.name) ASC",
      rating: "COALESCE((SELECT AVG(r.rating) FROM reviews r WHERE r.app_id=a.id AND r.status='visible'),0) DESC, a.id DESC",
      downloads: "COALESCE((SELECT SUM(v.downloads) FROM app_versions v WHERE v.app_id=a.id),0) DESC, a.id DESC" };
    const order = ORDER[Q.get("sort")] || ORDER.updated;
    const sel = "SELECT a.*, COALESCE(p.display_name,u.name) dev_name, COALESCE(p.verified,0) dev_verified ";
    if (Q.get("page")) {
      const pageSize = Math.min(50, Math.max(1, parseInt(Q.get("pageSize"), 10) || 12)), page = Math.max(1, parseInt(Q.get("page"), 10) || 1);
      const total = db.prepare("SELECT COUNT(*) c " + sql).get(...args).c;
      const rows = db.prepare(sel + sql + " ORDER BY " + order + " LIMIT ? OFFSET ?").all(...args, pageSize, (page - 1) * pageSize);
      return { status: 200, body: { apps: rows.map((a) => publicApp(a)), total, page, pageSize } };
    }
    const rows = db.prepare(sel + sql + " ORDER BY " + order + " LIMIT 100").all(...args);
    return { status: 200, body: { apps: rows.map((a) => publicApp(a)), total: rows.length } };
  });

  route("GET", "/api/apps/:slug", async (ctx) => {
    const a = appBySlug(ctx.params.slug);
    if (!a || !isPublic(a)) throw new HttpError(404, "not_found");
    const versions = db.prepare("SELECT id,version,version_code versionCode,min_sdk minSdk,abis,platform,changelog,size,sha256,downloads,created_at FROM app_versions WHERE app_id=? AND status='approved' ORDER BY id DESC").all(a.id);
    const reviews = db.prepare("SELECT r.id,r.user_id uid,r.rating,r.body,r.created_at,r.updated_at,u.name,CASE WHEN p.is_public=1 THEN p.handle END handle FROM reviews r JOIN users u ON u.id=r.user_id LEFT JOIN profiles p ON p.user_id=r.user_id WHERE r.app_id=? AND r.status='visible' ORDER BY r.id DESC LIMIT 50").all(a.id)
      .map((r) => ({ id: r.id, rating: r.rating, body: r.body, created_at: r.created_at, edited: !!r.updated_at, name: r.name, handle: r.handle || null, mine: !!(ctx.user && ctx.user.id === r.uid) }));
    return { status: 200, body: { app: publicApp(a, true), versions, reviews } };
  });

  /* ---------------- media (icons / screenshots): public only while the app is public; owner and staff always ---------------- */
  route("GET", "/api/media/:id", async (ctx) => {
    const m = db.prepare("SELECT m.*, a.developer_id, a.status app_status, a.id aid FROM app_media m JOIN apps a ON a.id=m.app_id WHERE m.id=?").get(Number(ctx.params.id));
    if (!m) throw new HttpError(404, "not_found");
    const u = ctx.user, staff = u && (u.role === "admin" || u.role === "moderator"), owner = u && u.id === m.developer_id;
    const pub = isPublic({ id: m.aid, status: m.app_status });
    if (!pub && !staff && !owner) throw new HttpError(404, "not_found");
    const file = path.join(uploadDir, "media", path.basename(m.file_key));
    let st; try { st = fs.statSync(file); } catch (e) { throw new HttpError(404, "not_found"); }
    ctx.res.writeHead(200, {
      "Content-Type": m.mime, "Content-Length": st.size, "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline",
      "Content-Security-Policy": "default-src 'none'; sandbox", "Cross-Origin-Resource-Policy": "same-origin",
      "Cache-Control": pub ? "public, max-age=3600" : "private, no-store"
    });
    fs.createReadStream(file).pipe(ctx.res);
    return { handled: true };
  });

  /* ---------------- download (public; tracked; integrity header) ---------------- */
  route("GET", "/api/download/:id", async (ctx) => {
    const v = db.prepare("SELECT v.*, a.status app_status FROM app_versions v JOIN apps a ON a.id=v.app_id WHERE v.id=?").get(Number(ctx.params.id));
    if (!v || v.status !== "approved" || v.stage !== "published" || v.app_status !== "approved") throw new HttpError(404, "not_found");   // only PUBLISHED releases are ever downloadable
    const file = path.join(uploadDir, path.basename(v.file_key));
    let st;
    try { st = fs.statSync(file); } catch (e) { log("error", "download: file missing on disk", { version: v.id }); throw new HttpError(410, "file_missing"); }
    if (st.size !== v.size) { log("error", "download: size mismatch", { version: v.id }); throw new HttpError(410, "file_corrupt"); }
    if (ctx.query.get("check") === "1") { ctx.res.writeHead(204, { "Cache-Control": "no-store" }); ctx.res.end(); return { handled: true }; }   // availability probe: no tracking
    const size = st.size, apk = v.file_name.toLowerCase().endsWith(".apk"), etag = '"' + v.sha256 + '"';
    let start = 0, end = size - 1, code = 200;
    const range = ctx.req.headers.range, ifRange = ctx.req.headers["if-range"];
    if (range && (!ifRange || ifRange === etag)) {          // resumable downloads (Chrome resumes interrupted APK downloads with Range)
      const m = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
      if (!m || (m[1] === "" && m[2] === "")) { ctx.res.writeHead(416, { "Content-Range": "bytes */" + size }); ctx.res.end(); return { handled: true }; }
      if (m[1] === "") start = Math.max(0, size - Number(m[2])); else { start = Number(m[1]); if (m[2] !== "") end = Math.min(end, Number(m[2])); }
      if (start > end || start >= size) { ctx.res.writeHead(416, { "Content-Range": "bytes */" + size }); ctx.res.end(); return { handled: true }; }
      code = 206;
    }
    if (start === 0) {   // count a download once, not every resume
      db.prepare("INSERT INTO downloads(version_id,user_id,ip_hash) VALUES (?,?,?)").run(v.id, ctx.user ? ctx.user.id : null, sec.sha256(ctx.ip).slice(0, 16));
      db.prepare("UPDATE app_versions SET downloads = downloads + 1 WHERE id=?").run(v.id);
    }
    const h = {
      "Content-Type": apk ? "application/vnd.android.package-archive" : "application/octet-stream",
      "Content-Length": end - start + 1,
      "Content-Disposition": `attachment; filename="${v.file_name.replace(/[^A-Za-z0-9._-]/g, "_")}"`,
      "X-Checksum-SHA256": v.sha256, "ETag": etag, "Accept-Ranges": "bytes", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"
    };
    if (code === 206) h["Content-Range"] = `bytes ${start}-${end}/${size}`;
    ctx.res.writeHead(code, h);
    fs.createReadStream(file, { start, end }).pipe(ctx.res);
    return { handled: true };
  });

  /* ---------------- app reports ---------------- */
  route("POST", "/api/apps/:slug/report", async (ctx) => {
    const u = requireUser(ctx);
    const a = appBySlug(ctx.params.slug);
    if (!a || !isPublic(a)) throw new HttpError(404, "not_found");
    const note = ctx.body.note == null ? "" : str(ctx.body.note, 0, 500);
    if (!REASONS.includes(ctx.body.reason)) return bad({ reason: "invalid" });
    if (note === undefined) return bad({ note: "invalid" });
    db.prepare("INSERT INTO reports(app_id,reporter_id,reason,note) VALUES (?,?,?,?)").run(a.id, u.id, ctx.body.reason, note);
    return { status: 201, body: { ok: true } };
  });
  route("GET", "/api/admin/reports", async (ctx) => {
    requireRole(ctx, ["admin", "moderator"]);
    return { status: 200, body: { reports: db.prepare("SELECT r.id, r.reason, r.note, r.status, r.created_at createdAt, a.slug, a.name FROM reports r JOIN apps a ON a.id=r.app_id ORDER BY (r.status='open') DESC, r.id DESC LIMIT 200").all() } };
  });
  route("PATCH", "/api/admin/reports/:id", async (ctx) => {
    const actor = requireRole(ctx, ["admin", "moderator"]);
    if (!["resolved", "dismissed"].includes(ctx.body.status)) return bad({ status: "invalid" });
    const r = db.prepare("UPDATE reports SET status=? WHERE id=?").run(ctx.body.status, Number(ctx.params.id));
    if (!r.changes) throw new HttpError(404, "not_found");
    audit(actor, "mod.report_" + ctx.body.status, "report:" + ctx.params.id, null, ctx.ip);
    return { status: 200, body: { ok: true } };
  });

  /* ---------------- wishlist ---------------- */
  route("GET", "/api/me/wishlist", async (ctx) => {
    const u = requireUser(ctx);
    return { status: 200, body: { slugs: db.prepare("SELECT a.slug FROM wishlist w JOIN apps a ON a.id=w.app_id WHERE w.user_id=? AND a.status='approved' AND EXISTS (SELECT 1 FROM app_versions v WHERE v.app_id=a.id AND v.status='approved') ORDER BY w.created_at DESC").all(u.id).map((r) => r.slug) } };
  });
  route("PUT", "/api/me/wishlist/:slug", async (ctx) => {
    const u = requireUser(ctx), a = appBySlug(ctx.params.slug);
    if (!a || !isPublic(a)) throw new HttpError(404, "not_found");
    db.prepare("INSERT OR IGNORE INTO wishlist(user_id,app_id) VALUES (?,?)").run(u.id, a.id);
    return { status: 200, body: { ok: true } };
  });
  route("DELETE", "/api/me/wishlist/:slug", async (ctx) => {
    const u = requireUser(ctx), a = appBySlug(ctx.params.slug);
    if (a) db.prepare("DELETE FROM wishlist WHERE user_id=? AND app_id=?").run(u.id, a.id);
    return { status: 200, body: { ok: true } };
  });

  /* ---------------- reviews: create/update (one per user), edit, delete, report ---------------- */
  function parseReview(b, partial) {
    const out = {}, errors = {};
    if (!partial || b.rating !== undefined) { if (!Number.isInteger(b.rating) || b.rating < 1 || b.rating > 5) errors.rating = "invalid"; else out.rating = b.rating; }
    if (!partial || b.body !== undefined) { const body = b.body == null ? "" : str(b.body, 0, 1000); if (body === undefined) errors.body = "invalid"; else out.body = body; }
    return { out, errors };
  }
  route("POST", "/api/apps/:slug/reviews", async (ctx) => {
    const u = requireUser(ctx), a = appBySlug(ctx.params.slug);
    if (!a || !isPublic(a)) throw new HttpError(404, "not_found");
    const p = parseReview(ctx.body, false);
    if (Object.keys(p.errors).length) return bad(p.errors);
    if (a.developer_id === u.id) throw new HttpError(403, "own_app");
    const ex = db.prepare("SELECT id,status FROM reviews WHERE app_id=? AND user_id=?").get(a.id, u.id);
    if (ex && ex.status === "removed") throw new HttpError(403, "review_removed");   // a moderator removed it; editing cannot bring it back
    if (ex) db.prepare("UPDATE reviews SET rating=?, body=?, updated_at=datetime('now') WHERE id=?").run(p.out.rating, p.out.body, ex.id);
    else db.prepare("INSERT INTO reviews(app_id,user_id,rating,body) VALUES (?,?,?,?)").run(a.id, u.id, p.out.rating, p.out.body);
    return { status: 200, body: { rating: rating(a.id) } };
  });
  const ownReview = (ctx) => {
    const u = requireUser(ctx), r = db.prepare("SELECT r.*, a.slug FROM reviews r JOIN apps a ON a.id=r.app_id WHERE r.id=?").get(Number(ctx.params.id));
    if (!r || r.user_id !== u.id || r.status !== "visible") throw new HttpError(404, "not_found");
    return r;
  };
  route("PATCH", "/api/reviews/:id", async (ctx) => {
    const r = ownReview(ctx), p = parseReview(ctx.body, true);
    if (Object.keys(p.errors).length) return bad(p.errors);
    if (!Object.keys(p.out).length) return bad({ rating: "required" });
    db.prepare("UPDATE reviews SET rating=?, body=?, updated_at=datetime('now') WHERE id=?").run(p.out.rating !== undefined ? p.out.rating : r.rating, p.out.body !== undefined ? p.out.body : r.body, r.id);
    return { status: 200, body: { rating: rating(r.app_id) } };
  });
  route("DELETE", "/api/reviews/:id", async (ctx) => {
    const r = ownReview(ctx);
    db.prepare("DELETE FROM reviews WHERE id=?").run(r.id);
    return { status: 200, body: { rating: rating(r.app_id) } };
  });
  route("POST", "/api/reviews/:id/report", async (ctx) => {
    const u = requireUser(ctx);
    const r = db.prepare("SELECT r.*, a.status app_status, a.id aid FROM reviews r JOIN apps a ON a.id=r.app_id WHERE r.id=?").get(Number(ctx.params.id));
    if (!r || r.status !== "visible" || !isPublic({ id: r.aid, status: r.app_status })) throw new HttpError(404, "not_found");
    if (r.user_id === u.id) throw new HttpError(403, "own_review");
    if (!REVIEW_REASONS.includes(ctx.body.reason)) return bad({ reason: "invalid" });
    const note = ctx.body.note == null ? "" : str(ctx.body.note, 0, 300);
    if (note === undefined) return bad({ note: "invalid" });
    if (db.prepare("SELECT 1 FROM review_reports WHERE review_id=? AND reporter_id=?").get(r.id, u.id)) throw new HttpError(409, "already_reported");
    db.prepare("INSERT INTO review_reports(review_id,reporter_id,reason,note) VALUES (?,?,?,?)").run(r.id, u.id, ctx.body.reason, note);
    return { status: 201, body: { ok: true } };
  });

  /* ---------------- my downloads ---------------- */
  route("GET", "/api/me/downloads", async (ctx) => {
    const u = requireUser(ctx);
    return { status: 200, body: { downloads: db.prepare("SELECT d.created_at createdAt, v.id versionId, v.version, v.sha256, a.slug, a.name FROM downloads d JOIN app_versions v ON v.id=d.version_id JOIN apps a ON a.id=v.app_id WHERE d.user_id=? ORDER BY d.id DESC LIMIT 100").all(u.id) } };
  });

  /* ---------------- analytics (real counts only; trends come in Part 3) ---------------- */
  route("GET", "/api/dev/analytics", async (ctx) => {
    const u = requireRole(ctx, ["developer", "admin"]);
    return { status: 200, body: { apps: db.prepare("SELECT a.slug, a.name, a.status, COALESCE(SUM(v.downloads),0) downloads, (SELECT COUNT(*) FROM wishlist w WHERE w.app_id=a.id) wishlisted FROM apps a LEFT JOIN app_versions v ON v.app_id=a.id WHERE a.developer_id=? GROUP BY a.id ORDER BY downloads DESC").all(u.id) } };
  });
  route("GET", "/api/admin/analytics", async (ctx) => {
    requireRole(ctx, ["admin", "moderator"]);
    const one = (s) => db.prepare(s).get().c;
    return { status: 200, body: {
      users: one("SELECT COUNT(*) c FROM users"), developers: one("SELECT COUNT(*) c FROM users WHERE role='developer'"),
      apps: one("SELECT COUNT(*) c FROM apps WHERE status='approved'"), pendingVersions: one("SELECT COUNT(*) c FROM app_versions WHERE stage IN ('submitted','under_review')"),
      openReports: one("SELECT COUNT(*) c FROM reports WHERE status='open'") + one("SELECT COUNT(*) c FROM review_reports WHERE status='open'"), downloads: one("SELECT COUNT(*) c FROM downloads"),
      topApps: db.prepare("SELECT a.slug, a.name, COALESCE(SUM(v.downloads),0) downloads FROM apps a LEFT JOIN app_versions v ON v.app_id=a.id WHERE a.status='approved' GROUP BY a.id ORDER BY downloads DESC LIMIT 5").all()
    } };
  });
  return { appBySlug, publicApp };
}
module.exports = { register };
