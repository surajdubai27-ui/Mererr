"use strict";
/* Pitara Modding Studio backend: user-submitted links, manual approval, safe embed URLs.
   We never host or proxy video — only embed where the platform allows it (YouTube, Drive preview, Vimeo) and
   otherwise the UI opens the original link in a new tab. */
const SCATS = ["mods", "tutorials", "gameplay", "reviews", "other"];
const clean = (v, min, max) => (typeof v === "string" && v.trim().length >= min && v.trim().length <= max ? v.trim().replace(/[\u0000-\u001f]/g, "") : undefined);

function parseVideo(raw) {
  let u;
  try { u = new URL(raw); } catch (e) { return null; }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  const h = u.hostname.replace(/^www\./, "").replace(/^m\./, "");
  let m;
  if (h === "youtu.be" && (m = u.pathname.match(/^\/([\w-]{11})$/))) return { platform: "youtube", id: m[1], url: "https://www.youtube.com/watch?v=" + m[1] };
  if (h === "youtube.com") {
    const v = u.searchParams.get("v");
    if (u.pathname === "/watch" && v && /^[\w-]{11}$/.test(v)) return { platform: "youtube", id: v, url: "https://www.youtube.com/watch?v=" + v };
    if ((m = u.pathname.match(/^\/(?:shorts|embed)\/([\w-]{11})$/))) return { platform: "youtube", id: m[1], url: "https://www.youtube.com/watch?v=" + m[1] };
  }
  if (h === "drive.google.com" && (m = u.pathname.match(/^\/file\/d\/([\w-]{10,})\//))) return { platform: "drive", id: m[1], url: "https://drive.google.com/file/d/" + m[1] + "/view" };
  if (h === "vimeo.com" && (m = u.pathname.match(/^\/(\d{6,12})$/))) return { platform: "vimeo", id: m[1], url: "https://vimeo.com/" + m[1] };
  if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(h) && u.href.length <= 300) return { platform: "other", id: null, url: u.href };   // external-open only
  return null;
}
function present(r) {
  const o = { id: r.id, title: r.title, category: r.category, platform: r.platform, url: r.url, embedUrl: null, thumb: null };
  if (r.platform === "youtube") { o.embedUrl = "https://www.youtube-nocookie.com/embed/" + r.ext_id; o.thumb = "https://i.ytimg.com/vi/" + r.ext_id + "/hqdefault.jpg"; }
  else if (r.platform === "drive") o.embedUrl = "https://drive.google.com/file/d/" + r.ext_id + "/preview";
  else if (r.platform === "vimeo") o.embedUrl = "https://player.vimeo.com/video/" + r.ext_id;
  return o;
}

function register(k) {
  const { route, db, audit, requireUser, requireRole, HttpError } = k;
  const bad = (fields) => ({ status: 400, body: { error: "validation", fields } });

  route("GET", "/api/studio/videos", async (ctx) => {
    const q = (ctx.query.get("q") || "").trim().slice(0, 60).toLowerCase(), cat = ctx.query.get("cat");
    let sql = "SELECT * FROM studio_videos WHERE status='approved'"; const args = [];
    if (cat && SCATS.includes(cat)) { sql += " AND category=?"; args.push(cat); }
    if (q) { sql += " AND LOWER(title) LIKE ? ESCAPE '\\'"; args.push("%" + q.replace(/[\\%_]/g, "\\$&") + "%"); }
    return { status: 200, body: { videos: db.prepare(sql + " ORDER BY id DESC LIMIT 200").all(...args).map(present) } };
  });

  route("POST", "/api/studio/videos", async (ctx) => {
    const u = requireUser(ctx), title = clean(ctx.body.title, 3, 100), errors = {};
    if (!title) errors.title = "invalid";
    if (!SCATS.includes(ctx.body.category)) errors.category = "invalid";
    const v = typeof ctx.body.url === "string" ? parseVideo(ctx.body.url.trim()) : null;
    if (!v) errors.url = "invalid";
    if (Object.keys(errors).length) return bad(errors);
    if (db.prepare("SELECT 1 FROM studio_videos WHERE url=?").get(v.url)) return { status: 409, body: { error: "validation", fields: { url: "taken" } } };
    // moderators/admins publish directly; everyone else goes through manual approval
    const status = ["admin", "moderator"].includes(u.role) ? "approved" : "pending";
    const r = db.prepare("INSERT INTO studio_videos(url,platform,ext_id,title,category,submitted_by,status) VALUES (?,?,?,?,?,?,?)").run(v.url, v.platform, v.id, title, ctx.body.category, u.id, status);
    audit(u, "studio.submit", "video:" + r.lastInsertRowid, { platform: v.platform }, ctx.ip);
    return { status: 201, body: { id: Number(r.lastInsertRowid), status } };
  });

  route("GET", "/api/admin/studio", async (ctx) => {
    requireRole(ctx, ["admin", "moderator"]);
    return { status: 200, body: { videos: db.prepare("SELECT * FROM studio_videos WHERE status='pending' ORDER BY id").all().map(present) } };
  });
  route("POST", "/api/admin/studio/:id/review", async (ctx) => {
    const actor = requireRole(ctx, ["admin", "moderator"]);
    if (!["approve", "reject"].includes(ctx.body.decision)) return bad({ decision: "invalid" });
    const r = db.prepare("UPDATE studio_videos SET status=? WHERE id=? AND status='pending'").run(ctx.body.decision === "approve" ? "approved" : "rejected", Number(ctx.params.id));
    if (!r.changes) throw new HttpError(404, "not_found");
    audit(actor, "studio." + ctx.body.decision, "video:" + ctx.params.id, null, ctx.ip);
    return { status: 200, body: { ok: true } };
  });
}
module.exports = { register, parseVideo };
