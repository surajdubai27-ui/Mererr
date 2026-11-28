"use strict";
/* Part 3: dynamic home sections, discovery facets, privacy-friendly analytics, rule-based recommendations,
   admin curation (featured / editor's picks / featured developers) and the Modding Studio "my submissions" dashboard.
   Everything is computed from real DB rows; empty results stay empty (nothing is invented). */

function register(k) {
  const { route, db, audit, requireUser, requireRole, HttpError, sec, publicApp } = k;
  const PUB = "a.status='approved' AND EXISTS (SELECT 1 FROM app_versions v WHERE v.app_id=a.id AND v.status='approved')";
  const BASE = "SELECT a.*, COALESCE(p.display_name,u.name) dev_name, COALESCE(p.verified,0) dev_verified FROM apps a JOIN users u ON u.id=a.developer_id LEFT JOIN developer_profiles p ON p.user_id=a.developer_id";
  const list = (where, order, limit, args) => db.prepare(`${BASE} WHERE ${PUB} ${where} ORDER BY ${order} LIMIT ${limit}`).all(...(args || [])).map((a) => publicApp(a));
  const SCORE = "((SELECT COUNT(*) FROM downloads d JOIN app_versions v ON v.id=d.version_id WHERE v.app_id=a.id AND d.created_at >= datetime('now','-7 day'))*3 + COALESCE((SELECT SUM(e.n) FROM app_events_daily e WHERE e.app_id=a.id AND e.kind='view' AND e.day >= date('now','-7 day')),0))";

  /* ---------------- recommendations: transparent rules, user-controlled ---------------- */
  function recs(u, limit) {
    const pref = db.prepare("SELECT enabled FROM rec_prefs WHERE user_id=?").get(u.id);
    if (pref && pref.enabled === 0) return { enabled: false, items: [] };
    const ids = new Set();
    for (const r of db.prepare("SELECT DISTINCT v.app_id id FROM downloads d JOIN app_versions v ON v.id=d.version_id WHERE d.user_id=?").all(u.id)) ids.add(r.id);
    const downloaded = new Set(ids);
    for (const r of db.prepare("SELECT app_id id FROM wishlist WHERE user_id=?").all(u.id)) ids.add(r.id);
    for (const r of db.prepare("SELECT app_id id FROM reviews WHERE user_id=? AND rating>=4 AND status='visible'").all(u.id)) ids.add(r.id);
    if (!ids.size) return { enabled: true, items: [] };                 // no signals -> nothing to recommend (no guessing)
    const cats = {}, tags = {};
    for (const id of ids) {
      const a = db.prepare("SELECT category FROM apps WHERE id=?").get(id); if (a) cats[a.category] = (cats[a.category] || 0) + 1;
      for (const t of db.prepare("SELECT tag FROM app_tags WHERE app_id=?").all(id)) tags[t.tag] = (tags[t.tag] || 0) + 1;
    }
    const dismissed = new Set(db.prepare("SELECT app_id id FROM rec_dismissed WHERE user_id=?").all(u.id).map((r) => r.id));
    const out = [];
    for (const a of db.prepare(`${BASE} WHERE ${PUB} AND a.developer_id<>? ORDER BY a.updated_at DESC LIMIT 300`).all(u.id)) {
      if (downloaded.has(a.id) || dismissed.has(a.id)) continue;
      const at = db.prepare("SELECT tag FROM app_tags WHERE app_id=?").all(a.id).map((r) => r.tag).filter((t) => tags[t]);
      const cs = cats[a.category] || 0; if (!cs && !at.length) continue;
      const reason = cs ? { rule: "category", category: a.category } : { rule: "tag", tag: at[0] };
      out.push({ score: cs * 2 + at.length, app: publicApp(a), reason });
    }
    out.sort((x, y) => y.score - x.score || (y.app.rating || 0) - (x.app.rating || 0));
    return { enabled: true, items: out.slice(0, limit || 8).map((o) => Object.assign({}, o.app, { reason: o.reason })) };
  }
  route("GET", "/api/me/recommendations", async (ctx) => ({ status: 200, body: recs(requireUser(ctx), 12) }));
  route("PUT", "/api/me/recommendations", async (ctx) => {
    const u = requireUser(ctx); if (typeof ctx.body.enabled !== "boolean") throw new HttpError(400, "validation");
    db.prepare("INSERT INTO rec_prefs(user_id,enabled) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET enabled=excluded.enabled").run(u.id, ctx.body.enabled ? 1 : 0);
    return { status: 200, body: { enabled: ctx.body.enabled } };
  });
  route("POST", "/api/me/recommendations/dismiss", async (ctx) => {
    const u = requireUser(ctx), a = db.prepare("SELECT id FROM apps WHERE slug=?").get(String(ctx.body.slug || ""));
    if (!a) throw new HttpError(404, "not_found");
    db.prepare("INSERT OR IGNORE INTO rec_dismissed(user_id,app_id) VALUES (?,?)").run(u.id, a.id); return { status: 200, body: { ok: true } };
  });
  route("DELETE", "/api/me/recommendations/dismissed", async (ctx) => {
    const u = requireUser(ctx); const r = db.prepare("DELETE FROM rec_dismissed WHERE user_id=?").run(u.id); return { status: 200, body: { cleared: r.changes } };
  });

  /* ---------------- homepage sections ---------------- */
  route("GET", "/api/home", async (ctx) => {
    const developers = db.prepare("SELECT u.id, COALESCE(dp.display_name,u.name) name, COALESCE(dp.verified,0) verified, CASE WHEN pr.is_public=1 THEN pr.handle END handle, (SELECT COUNT(*) FROM apps a WHERE a.developer_id=u.id AND " + PUB + ") appCount FROM featured_developers f JOIN users u ON u.id=f.user_id LEFT JOIN developer_profiles dp ON dp.user_id=u.id LEFT JOIN profiles pr ON pr.user_id=u.id WHERE u.status='active' ORDER BY f.created_at DESC LIMIT 8").all()
      .filter((d) => d.appCount > 0).map((d) => ({ name: d.name, verified: !!d.verified, handle: d.handle || null, appCount: d.appCount }));
    const rec = ctx.user ? recs(ctx.user, 8) : { enabled: false, items: [] };
    return { status: 200, body: {
      featured: list("AND a.id IN (SELECT app_id FROM app_flags WHERE featured=1)", "(SELECT updated_at FROM app_flags f WHERE f.app_id=a.id) DESC", 8),
      trending: list(`AND ${SCORE} > 0`, SCORE + " DESC, a.id DESC", 8),
      recent: list("", "a.created_at DESC", 8),
      popularCategories: db.prepare("SELECT a.category slug, COUNT(*) count FROM apps a WHERE " + PUB + " GROUP BY a.category ORDER BY count DESC, slug LIMIT 8").all(),
      verified: list("AND a.verified_app=1", "a.updated_at DESC", 8),
      editorsPicks: list("AND a.id IN (SELECT app_id FROM app_flags WHERE editors_pick=1)", "(SELECT updated_at FROM app_flags f WHERE f.app_id=a.id) DESC", 8),
      recommended: rec.items, recommendedEnabled: rec.enabled, loggedIn: !!ctx.user,
      updates: list("AND (SELECT COUNT(*) FROM app_versions v WHERE v.app_id=a.id AND v.status='approved')>=2", "(SELECT MAX(v.created_at) FROM app_versions v WHERE v.app_id=a.id AND v.status='approved') DESC", 8),
      developers } };
  });

  /* ---------------- discovery facets ---------------- */
  route("GET", "/api/discover/facets", async () => ({ status: 200, body: {
    tags: db.prepare("SELECT t.tag, COUNT(*) n FROM app_tags t JOIN apps a ON a.id=t.app_id WHERE " + PUB + " GROUP BY t.tag ORDER BY n DESC, t.tag LIMIT 30").all(),
    platforms: db.prepare("SELECT DISTINCT v.platform FROM app_versions v JOIN apps a ON a.id=v.app_id WHERE v.status='approved' AND " + PUB + " ORDER BY v.platform").all().map((r) => r.platform) } }));

  /* ---------------- events: aggregate counters only; no user id, no IP stored; DNT / Sec-GPC honoured ---------------- */
  const seen = new Set(), evLimit = sec.rateLimiter(120, 60 * 1000);   // per IP, in memory
  route("POST", "/api/events", async (ctx) => {
    if (!evLimit(ctx.ip)) throw new HttpError(429, "rate_limited");
    const h = ctx.req.headers;
    if (h["dnt"] === "1" || h["sec-gpc"] === "1") return { status: 200, body: { recorded: false, reason: "dnt" } };
    const kind = ctx.body.kind; if (kind !== "view" && kind !== "share") throw new HttpError(400, "validation");
    const a = db.prepare("SELECT * FROM apps a WHERE a.slug=?").get(String(ctx.body.slug || ""));
    if (!a || !k.isPublic(a)) throw new HttpError(404, "not_found");
    const day = new Date().toISOString().slice(0, 10), key = [sec.sha256(ctx.ip).slice(0, 12), a.id, kind, day].join("|");
    if (seen.has(key)) return { status: 200, body: { recorded: false, reason: "duplicate" } };     // one per visitor per app per day (kept in memory only)
    if (seen.size > 50000) seen.clear(); seen.add(key);
    db.prepare("INSERT INTO app_events_daily(app_id,day,kind,n) VALUES (?,?,?,1) ON CONFLICT(app_id,day,kind) DO UPDATE SET n=n+1").run(a.id, day, kind);
    return { status: 200, body: { recorded: true } };
  });

  /* ---------------- analytics (real events only) ---------------- */
  function analytics(appIds, days) {
    const from = new Date(Date.now() - (days - 1) * 86400000).toISOString().slice(0, 10), labels = [];
    for (let i = days - 1; i >= 0; i--) labels.push(new Date(Date.now() - i * 86400000).toISOString().slice(0, 10));
    const where = appIds ? ` AND app_id IN (${appIds.map(() => "?").join(",") || "NULL"})` : "", a = appIds || [];
    const ev = (kind) => { const m = {}; for (const r of db.prepare(`SELECT day, SUM(n) n FROM app_events_daily WHERE kind=? AND day>=?${where} GROUP BY day`).all(kind, from, ...a)) m[r.day] = r.n; return labels.map((d) => m[d] || 0); };
    const dm = {}; for (const r of db.prepare(`SELECT date(d.created_at) day, COUNT(*) n FROM downloads d JOIN app_versions v ON v.id=d.version_id WHERE date(d.created_at)>=?${where.replace("app_id", "v.app_id")} GROUP BY day`).all(from, ...a)) dm[r.day] = r.n;
    const series = { labels, views: ev("view"), shares: ev("share"), downloads: labels.map((d) => dm[d] || 0) };
    const sum = (x) => x.reduce((p, c) => p + c, 0);
    const per = db.prepare(`SELECT a.slug, a.name, COALESCE((SELECT SUM(n) FROM app_events_daily e WHERE e.app_id=a.id AND e.kind='view' AND e.day>=?),0) views, (SELECT COUNT(*) FROM downloads d JOIN app_versions v ON v.id=d.version_id WHERE v.app_id=a.id AND date(d.created_at)>=?) downloads FROM apps a WHERE ${appIds ? "a.id IN (" + (appIds.map(() => "?").join(",") || "NULL") + ")" : PUB} ORDER BY downloads DESC, views DESC LIMIT 20`).all(from, from, ...a);
    return { days, series, totals: { views: sum(series.views), shares: sum(series.shares), downloads: sum(series.downloads) }, apps: per };
  }
  const daysOf = (ctx) => Math.min(90, Math.max(7, parseInt(ctx.query.get("days"), 10) || 30));
  route("GET", "/api/dev/analytics/trends", async (ctx) => {
    const u = requireRole(ctx, ["developer", "admin"]);
    return { status: 200, body: analytics(db.prepare("SELECT id FROM apps WHERE developer_id=?").all(u.id).map((r) => r.id), daysOf(ctx)) };
  });
  route("GET", "/api/admin/analytics/trends", async (ctx) => { requireRole(ctx, ["admin", "moderator"]); return { status: 200, body: analytics(null, daysOf(ctx)) }; });

  /* ---------------- curation (admin only) ---------------- */
  route("GET", "/api/admin/curation", async (ctx) => {
    requireRole(ctx, ["admin"]);
    return { status: 200, body: {
      apps: db.prepare("SELECT a.id, a.name, a.slug, COALESCE(f.featured,0) featured, COALESCE(f.editors_pick,0) editorsPick FROM apps a LEFT JOIN app_flags f ON f.app_id=a.id WHERE " + PUB + " ORDER BY a.name").all().map((r) => ({ id: r.id, name: r.name, slug: r.slug, featured: !!r.featured, editorsPick: !!r.editorsPick })),
      developers: db.prepare("SELECT u.id, COALESCE(dp.display_name,u.name) name, EXISTS(SELECT 1 FROM featured_developers f WHERE f.user_id=u.id) featured FROM users u LEFT JOIN developer_profiles dp ON dp.user_id=u.id WHERE u.role='developer' AND u.status='active' ORDER BY name").all().map((r) => ({ id: r.id, name: r.name, featured: !!r.featured })) } };
  });
  route("PUT", "/api/admin/apps/:id/flags", async (ctx) => {
    const u = requireRole(ctx, ["admin"]), id = Number(ctx.params.id), b = ctx.body || {};
    if (!db.prepare("SELECT 1 FROM apps WHERE id=?").get(id)) throw new HttpError(404, "not_found");
    if ((b.featured !== undefined && typeof b.featured !== "boolean") || (b.editorsPick !== undefined && typeof b.editorsPick !== "boolean")) throw new HttpError(400, "validation");
    const cur = db.prepare("SELECT * FROM app_flags WHERE app_id=?").get(id) || { featured: 0, editors_pick: 0 };
    const f = b.featured === undefined ? cur.featured : (b.featured ? 1 : 0), e = b.editorsPick === undefined ? cur.editors_pick : (b.editorsPick ? 1 : 0);
    db.prepare("INSERT INTO app_flags(app_id,featured,editors_pick,updated_at) VALUES (?,?,?,datetime('now')) ON CONFLICT(app_id) DO UPDATE SET featured=excluded.featured, editors_pick=excluded.editors_pick, updated_at=excluded.updated_at").run(id, f, e);
    audit(u, "admin.app_flags", "app:" + id, { featured: !!f, editorsPick: !!e }, ctx.ip);
    return { status: 200, body: { featured: !!f, editorsPick: !!e } };
  });
  route("PUT", "/api/admin/developers/:id/featured", async (ctx) => {
    const u = requireRole(ctx, ["admin"]), id = Number(ctx.params.id);
    if (typeof ctx.body.featured !== "boolean") throw new HttpError(400, "validation");
    const t = db.prepare("SELECT role FROM users WHERE id=?").get(id); if (!t || t.role !== "developer") throw new HttpError(404, "not_found");
    if (ctx.body.featured) db.prepare("INSERT OR IGNORE INTO featured_developers(user_id) VALUES (?)").run(id); else db.prepare("DELETE FROM featured_developers WHERE user_id=?").run(id);
    audit(u, "admin.developer_featured", "user:" + id, { featured: ctx.body.featured }, ctx.ip);
    return { status: 200, body: { featured: ctx.body.featured } };
  });

  /* ---------------- Modding Studio dashboard ---------------- */
  route("GET", "/api/studio/mine", async (ctx) => {
    const u = requireUser(ctx);
    const rows = db.prepare("SELECT id,title,category,url,status,created_at createdAt FROM studio_videos WHERE submitted_by=? ORDER BY id DESC LIMIT 100").all(u.id);
    const counts = { pending: 0, approved: 0, rejected: 0 }; rows.forEach((r) => { counts[r.status]++; });
    return { status: 200, body: { videos: rows, counts } };
  });
}
module.exports = { register };
