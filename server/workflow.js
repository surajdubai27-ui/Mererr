"use strict";
/* Developer submission workflow + moderation of releases + app media.
   Stages: draft -> submitted -> under_review -> changes_requested | approved | rejected -> published.
   `app_versions.status` keeps the Part 1 meaning and is the only thing public queries read: status='approved' <=> stage='published'. */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const cfg = require("./config");
const { str, bad, slugify, now, readBody, HttpError } = require("./util");
const { inspectApk, EXTS, VERSION_RE, ABIS } = require("./apk");
const { imageInfo } = require("./images");

const LANGS = ["en", "hi", "hinglish"];
const EDITABLE = ["draft", "changes_requested", "rejected"];
const PRE_APPROVAL = ["draft", "submitted", "under_review", "changes_requested", "rejected"];
const TAG_RE = /^[\p{L}\p{N}][\p{L}\p{N} -]{0,23}$/u;
const statusOf = (stage) => (stage === "published" ? "approved" : stage === "rejected" ? "rejected" : "pending");
const MEDIA = { icon: { max: 1024 * 1024, min: 64, maxSide: 1024 }, screenshot: { max: 3 * 1024 * 1024, min: 240, maxSide: 4096, maxCount: 8 } };

function normTags(v) {
  if (!Array.isArray(v) || v.length > 10) return null;
  const out = new Set();
  for (const t of v) {
    if (typeof t !== "string") return null;
    const n = t.trim().toLowerCase().replace(/\s+/g, " ");
    if (!TAG_RE.test(n)) return null;
    out.add(n);
  }
  return [...out].sort();
}
function normFeatures(v) {
  if (!Array.isArray(v) || v.length > 10) return null;
  const out = [];
  for (const f of v) { const s = str(f, 2, 80); if (s === undefined) return null; out.push(s); }
  return out;
}

function register(k) {
  const { route, db, audit, requireUser, requireRole, sec, log, uploadDir, notify, categories, svc } = k;
  const mediaDir = path.join(uploadDir, "media");
  fs.mkdirSync(uploadDir, { recursive: true }); fs.mkdirSync(mediaDir, { recursive: true });
  const maxBytes = cfg.maxUploadMb * 1024 * 1024;
  const requireDev = (ctx) => requireRole(ctx, ["developer", "admin"]);
  const isStaff = (u) => u.role === "admin" || u.role === "moderator";

  function ownApp(ctx, id) {
    const u = requireDev(ctx);
    const a = db.prepare("SELECT * FROM apps WHERE id=?").get(Number(id));
    if (!a || (a.developer_id !== u.id && u.role !== "admin")) throw new HttpError(404, "not_found");   // 404 not 403: don't reveal other developers' apps
    return a;
  }
  function ownVersion(ctx, id) {
    const u = requireDev(ctx);
    const v = db.prepare("SELECT v.*, a.developer_id, a.name app_name, a.slug app_slug, a.status app_status FROM app_versions v JOIN apps a ON a.id=v.app_id WHERE v.id=?").get(Number(id));
    if (!v || (v.developer_id !== u.id && u.role !== "admin")) throw new HttpError(404, "not_found");
    return v;
  }
  const event = (versionId, actor, action, note, internal) => db.prepare("INSERT INTO version_events(version_id,actor_id,action,note,internal) VALUES (?,?,?,?,?)").run(versionId, actor ? actor.id : null, action, note || null, internal ? 1 : 0);
  function setStage(id, stage, extra) {   // extra = { column: value } (column names are constants in this file, never user input)
    const cols = Object.assign({ stage, status: statusOf(stage) }, extra || {}), keys = Object.keys(cols);
    db.prepare(`UPDATE app_versions SET ${keys.map((c) => c + "=?").join(",")} WHERE id=?`).run(...keys.map((c) => cols[c]), id);
  }
  const touchApp = (id) => db.prepare("UPDATE apps SET updated_at=? WHERE id=?").run(now(), id);
  const emailGate = (u) => { if (svc.requireVerifiedEmail && !u.email_verified) throw new HttpError(403, "email_unverified"); };

  /* ---- metadata ---- */
  function parseMeta(b, partial) {
    const out = {}, errors = {};
    if (!partial || b.name !== undefined) { const n = str(b.name, 2, 60); if (!n) errors.name = "invalid"; else out.name = n; }
    if (b.shortDesc !== undefined) { const s = b.shortDesc === null || b.shortDesc === "" ? "" : str(b.shortDesc, 1, 80); if (s === undefined) errors.shortDesc = "invalid"; else out.shortDesc = s; }
    if (!partial || b.description !== undefined) { const d = str(b.description, 10, 4000); if (!d) errors.description = "invalid"; else out.description = d; }
    if (!partial || b.category !== undefined) { if (typeof b.category !== "string" || !categories.has(b.category)) errors.category = "invalid"; else out.category = b.category; }
    if (b.descLang !== undefined) { if (!LANGS.includes(b.descLang)) errors.descLang = "invalid"; else out.descLang = b.descLang; }
    if (b.tags !== undefined) { const t = normTags(b.tags); if (!t) errors.tags = "invalid"; else out.tags = t; }
    if (b.features !== undefined) { const f = normFeatures(b.features); if (!f) errors.features = "invalid"; else out.features = f; }
    return { out, errors };
  }
  function applyMeta(appId, m) {
    const sets = [], args = [];
    const map = { name: "name", shortDesc: "short_desc", description: "description", category: "category", descLang: "desc_lang" };
    for (const f of Object.keys(map)) if (m[f] !== undefined) { sets.push(map[f] + "=?"); args.push(m[f]); }
    if (m.features !== undefined) { sets.push("features=?"); args.push(JSON.stringify(m.features)); }
    if (sets.length) db.prepare(`UPDATE apps SET ${sets.join(",")}, updated_at=? WHERE id=?`).run(...args, now(), appId);
    if (m.tags !== undefined) {
      db.prepare("DELETE FROM app_tags WHERE app_id=?").run(appId);
      for (const t of m.tags) db.prepare("INSERT INTO app_tags(app_id,tag) VALUES (?,?)").run(appId, t);
    }
  }
  const tagsOf = (id) => db.prepare("SELECT tag FROM app_tags WHERE app_id=? ORDER BY tag").all(id).map((r) => r.tag);
  const devVersion = (v) => ({ id: v.id, version: v.version, versionCode: v.version_code, minSdk: v.min_sdk, abis: v.abis ? v.abis.split(",") : [], detectedAbis: v.detected_abis ? v.detected_abis.split(",") : [], platform: v.platform,
    stage: v.stage, status: v.status, rejectReason: v.reject_reason, size: v.size, sha256: v.sha256, fileName: v.file_name, changelog: v.changelog || "", autoPublish: !!v.auto_publish, downloads: v.downloads, createdAt: v.created_at, submittedAt: v.submitted_at, publishedAt: v.published_at });
  const mediaOf = (id) => ({
    icon: (db.prepare("SELECT id,width,height FROM app_media WHERE app_id=? AND kind='icon'").get(id) || null),
    screenshots: db.prepare("SELECT id,width,height FROM app_media WHERE app_id=? AND kind='screenshot' ORDER BY position,id").all(id)
  });
  const withUrl = (m) => (m ? Object.assign({ url: "/api/media/" + m.id }, m) : null);
  function appFull(a) {
    const md = mediaOf(a.id);
    return { id: a.id, slug: a.slug, name: a.name, shortDesc: a.short_desc || "", description: a.description, descLang: a.desc_lang, category: a.category, status: a.status, verified: !!a.verified_app,
      takedownReason: a.takedown_reason || null, everPublished: !!a.ever_published, tags: tagsOf(a.id), features: a.features ? JSON.parse(a.features) : [], updatedAt: a.updated_at,
      media: { icon: withUrl(md.icon), screenshots: md.screenshots.map(withUrl) },
      versions: db.prepare("SELECT * FROM app_versions WHERE app_id=? ORDER BY id DESC").all(a.id).map(devVersion) };
  }
  function removeFiles(versionKeys, mediaKeys) {
    for (const key of versionKeys) fs.rmSync(path.join(uploadDir, path.basename(key)), { force: true });
    for (const key of mediaKeys) fs.rmSync(path.join(mediaDir, path.basename(key)), { force: true });
  }
  function removeAppFiles(appId) {
    removeFiles(db.prepare("SELECT file_key k FROM app_versions WHERE app_id=?").all(appId).map((r) => r.k), db.prepare("SELECT file_key k FROM app_media WHERE app_id=?").all(appId).map((r) => r.k));
  }

  /* ---------------- developer: public profile (the "verified" flag is NOT editable here: admins only) ---------------- */
  route("PUT", "/api/dev/profile", async (ctx) => {
    const u = requireDev(ctx);
    const display = str(ctx.body.displayName, 2, 60), bio = ctx.body.bio == null ? "" : str(ctx.body.bio, 0, 500);
    const site = ctx.body.website == null || ctx.body.website === "" ? "" : str(ctx.body.website, 4, 200);
    const errors = {};
    if (!display) errors.displayName = "invalid";
    if (bio === undefined) errors.bio = "invalid";
    if (site === undefined || (site && !/^https:\/\/[^\s]+$/.test(site))) errors.website = "invalid";
    if (Object.keys(errors).length) return bad(errors);
    db.prepare("INSERT INTO developer_profiles(user_id,display_name,website,bio) VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET display_name=excluded.display_name, website=excluded.website, bio=excluded.bio").run(u.id, display, site, bio);
    return { status: 200, body: { ok: true } };
  });
  route("GET", "/api/dev/profile", async (ctx) => {
    const u = requireDev(ctx);
    return { status: 200, body: { profile: db.prepare("SELECT display_name displayName, website, bio, verified FROM developer_profiles WHERE user_id=?").get(u.id) || null } };
  });

  /* ---------------- developer: apps ---------------- */
  route("POST", "/api/dev/apps", async (ctx) => {
    const u = requireDev(ctx);
    const p = parseMeta(ctx.body, false);
    if (Object.keys(p.errors).length) return bad(p.errors);
    const m = p.out, lang = m.descLang || "en";
    let slug = slugify(m.name), n = 1;
    while (db.prepare("SELECT 1 FROM apps WHERE slug=?").get(slug)) slug = slugify(m.name) + "-" + (++n);
    const r = db.prepare("INSERT INTO apps(slug,developer_id,name,category,description,desc_lang,short_desc,features) VALUES (?,?,?,?,?,?,?,?)").run(slug, u.id, m.name, m.category, m.description, lang, m.shortDesc || null, JSON.stringify(m.features || []));
    const id = Number(r.lastInsertRowid);
    if (m.tags) applyMeta(id, { tags: m.tags });
    audit(u, "dev.app_create", "app:" + id, { slug }, ctx.ip);
    return { status: 201, body: { app: { id, slug, status: "draft" } } };
  });

  route("GET", "/api/dev/apps", async (ctx) => {
    const u = requireDev(ctx);
    const apps = db.prepare("SELECT id,slug,name,category,status,verified_app verified,takedown_reason,updated_at FROM apps WHERE developer_id=? ORDER BY id DESC").all(u.id);
    for (const a of apps) {
      a.takedownReason = a.takedown_reason || null; delete a.takedown_reason;
      a.versions = db.prepare("SELECT * FROM app_versions WHERE app_id=? ORDER BY id DESC").all(a.id).map(devVersion);
    }
    return { status: 200, body: { apps } };
  });
  route("GET", "/api/dev/apps/:id", async (ctx) => ({ status: 200, body: { app: appFull(ownApp(ctx, ctx.params.id)) } }));

  route("PATCH", "/api/dev/apps/:id", async (ctx) => {
    const a = ownApp(ctx, ctx.params.id);
    const p = parseMeta(ctx.body, true);
    if (Object.keys(p.errors).length) return bad(p.errors);
    if (!Object.keys(p.out).length) return bad({ description: "required" });
    if (p.out.name !== undefined && a.ever_published && p.out.name !== a.name) return bad({ name: "locked" });   // a published app's name is its identity
    if (a.status === "suspended") throw new HttpError(403, "app_suspended");
    applyMeta(a.id, p.out);
    audit(ctx.user, "dev.app_update", "app:" + a.id, { fields: Object.keys(p.out) }, ctx.ip);
    return { status: 200, body: { ok: true } };
  });

  route("DELETE", "/api/dev/apps/:id", async (ctx) => {
    const a = ownApp(ctx, ctx.params.id);
    if (a.ever_published || db.prepare("SELECT 1 FROM app_versions WHERE app_id=? AND status='approved'").get(a.id)) throw new HttpError(409, "published_app");
    removeAppFiles(a.id);
    db.prepare("DELETE FROM apps WHERE id=?").run(a.id);
    audit(ctx.user, "dev.app_delete", "app:" + a.id, { slug: a.slug }, ctx.ip);
    return { status: 200, body: { ok: true } };
  });

  /* ---------------- uploads ---------------- */
  /* Streams the request body to a random key, hashing as it goes. Returns { key, dest, size, sha256 } or throws. */
  async function storeUpload(ctx) {
    const declared = Number(ctx.req.headers["content-length"]);
    if (!Number.isFinite(declared) || declared <= 0) throw new HttpError(411, "length_required");
    if (declared > maxBytes) { ctx.req.resume(); throw new HttpError(413, "too_large"); }
    const key = crypto.randomBytes(16).toString("hex") + ".bin", dest = path.join(uploadDir, key);
    const hash = crypto.createHash("sha256");
    let size = 0, failed = null;
    await new Promise((resolve) => {
      const out = fs.createWriteStream(dest, { flags: "wx", mode: 0o600 });
      ctx.req.on("data", (c) => { size += c.length; if (size > maxBytes) { failed = new HttpError(413, "too_large"); ctx.req.unpipe(out); out.destroy(); resolve(); } else hash.update(c); });
      ctx.req.on("error", (e) => { failed = e; out.destroy(); resolve(); });
      ctx.req.pipe(out);
      out.on("finish", resolve); out.on("error", (e) => { failed = failed || e; resolve(); });
    });
    if (!failed && size !== declared) failed = new HttpError(400, "incomplete_upload");
    if (failed) { fs.rmSync(dest, { force: true }); throw failed; }
    return { key, dest, size, sha256: hash.digest("hex") };
  }
  /* Server-side checks on a stored file. Returns detected ABIs, or a validation response. */
  /* Optional malware-scan hook: UPLOAD_SCAN_CMD=/path/to/scanner (called as `scanner <file>`; exit 0 = clean, anything else / timeout = reject). */
  function scanStored(up) {
    const cmd = process.env.UPLOAD_SCAN_CMD;
    if (!cmd) return null;
    const r = require("child_process").spawnSync(cmd, [up.dest], { timeout: (Number(process.env.UPLOAD_SCAN_TIMEOUT_S) || 30) * 1000, stdio: "ignore", shell: false });
    if (r.status === 0 && !r.error) return null;
    fs.rmSync(up.dest, { force: true });
    log("warn", "upload rejected by scan hook", { status: r.status, signal: r.signal || null, error: r.error ? String(r.error.code || r.error.message) : null });
    return { status: 422, body: { error: "scan_failed" } };
  }
  function checkStored(up, isApk, abis) {
    const scanErr = scanStored(up); if (scanErr) return { err: scanErr };
    if (!isApk) return { detected: [] };
    let info = null;
    try { info = inspectApk(up.dest); } catch (e) { info = null; }
    if (!info) { fs.rmSync(up.dest, { force: true }); return { err: bad({ file: "invalid_apk" }) }; }
    if (info.abis.some((x) => !abis.includes(x))) { fs.rmSync(up.dest, { force: true }); return { err: bad({ abis: "mismatch" }) }; }   // declared ABIs must cover the native libs inside
    return { detected: info.abis };
  }

  /* PUT /api/dev/apps/:id/versions?version=&file=&changelog=&versionCode=&minSdk=&abis=&draft=1&autoPublish=0  (body = file bytes) */
  route("PUT", "/api/dev/apps/:id/versions", async (ctx) => {
    const a = ownApp(ctx, ctx.params.id), u = ctx.user, q = ctx.query;
    const version = q.get("version") || "", fileName = path.basename(q.get("file") || ""), changelog = (q.get("changelog") || "").slice(0, 1000);
    const draft = q.get("draft") === "1", autoPublish = q.get("autoPublish") === "0" ? 0 : 1;
    const errors = {}, ext = path.extname(fileName).toLowerCase(), isApk = ext === ".apk";
    if (!VERSION_RE.test(version)) errors.version = "invalid";
    if (!EXTS.includes(ext)) errors.file = "invalid_type";
    let vcode = null, minSdk = null, abis = null;
    if (isApk) {
      vcode = Number(q.get("versionCode")); minSdk = Number(q.get("minSdk"));
      abis = (q.get("abis") || "").split(",").map((x) => x.trim()).filter(Boolean);
      if (!Number.isInteger(vcode) || vcode < 1 || vcode > 2147483647) errors.versionCode = "invalid";
      if (!Number.isInteger(minSdk) || minSdk < 1 || minSdk > 40) errors.minSdk = "invalid";
      if (!abis.length || abis.some((x) => !ABIS.includes(x))) errors.abis = "invalid";
    }
    if (Object.keys(errors).length) return bad(errors);
    if (!draft) emailGate(u);
    if (a.status === "suspended") throw new HttpError(403, "app_suspended");
    if (isApk && db.prepare("SELECT 1 FROM app_versions WHERE app_id=? AND version_code=?").get(a.id, vcode)) return { status: 409, body: { error: "validation", fields: { versionCode: "taken" } } };
    if (db.prepare("SELECT 1 FROM app_versions WHERE app_id=? AND version=?").get(a.id, version)) return { status: 409, body: { error: "validation", fields: { version: "taken" } } };
    const up = await storeUpload(ctx);
    const chk = checkStored(up, isApk, abis);
    if (chk.err) return chk.err;
    const stage = draft ? "draft" : "submitted";
    const r = db.prepare("INSERT INTO app_versions(app_id,version,changelog,file_key,file_name,size,sha256,platform,version_code,min_sdk,abis,detected_abis,stage,status,auto_publish,submitted_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',?,?)")
      .run(a.id, version, changelog, up.key, fileName, up.size, up.sha256, isApk ? "android" : "other", vcode, minSdk, abis ? abis.join(",") : null, chk.detected.join(","), stage, autoPublish, draft ? null : now());
    const id = Number(r.lastInsertRowid);
    if (!draft) {
      event(id, u, "submitted");
      if (a.status === "draft" || a.status === "rejected") db.prepare("UPDATE apps SET status='pending', updated_at=? WHERE id=?").run(now(), a.id);
    }
    audit(u, "dev.version_upload", "app:" + a.id, { version, size: up.size, draft }, ctx.ip);
    return { status: 201, body: { version: { id, version, versionCode: vcode, size: up.size, status: "pending", stage, detectedAbis: chk.detected } } };
  }, { raw: true });

  /* ---------------- developer: releases ---------------- */
  route("PATCH", "/api/dev/versions/:id", async (ctx) => {
    const v = ownVersion(ctx, ctx.params.id), b = ctx.body, errors = {}, set = {};
    const keys = Object.keys(b);
    const onlyAuto = keys.length === 1 && keys[0] === "autoPublish";
    if (b.changelog !== undefined) { const c = str(b.changelog, 0, 1000); if (c === undefined) errors.changelog = "invalid"; else set.changelog = c; }
    if (b.version !== undefined) { if (typeof b.version !== "string" || !VERSION_RE.test(b.version)) errors.version = "invalid"; else set.version = b.version; }
    if (b.autoPublish !== undefined) { if (typeof b.autoPublish !== "boolean") errors.autoPublish = "invalid"; else set.auto_publish = b.autoPublish ? 1 : 0; }
    if (v.platform === "android") {
      if (b.versionCode !== undefined) { if (!Number.isInteger(b.versionCode) || b.versionCode < 1 || b.versionCode > 2147483647) errors.versionCode = "invalid"; else set.version_code = b.versionCode; }
      if (b.minSdk !== undefined) { if (!Number.isInteger(b.minSdk) || b.minSdk < 1 || b.minSdk > 40) errors.minSdk = "invalid"; else set.min_sdk = b.minSdk; }
      if (b.abis !== undefined) {
        if (!Array.isArray(b.abis) || !b.abis.length || b.abis.some((x) => !ABIS.includes(x))) errors.abis = "invalid";
        else if ((v.detected_abis ? v.detected_abis.split(",") : []).some((x) => !b.abis.includes(x))) errors.abis = "mismatch";
        else set.abis = [...new Set(b.abis)].join(",");
      }
    } else if (["versionCode", "minSdk", "abis"].some((f) => b[f] !== undefined)) errors.versionCode = "not_android";
    if (!Object.keys(set).length && !Object.keys(errors).length) errors.changelog = "required";
    if (Object.keys(errors).length) return bad(errors);
    if (!(onlyAuto ? PRE_APPROVAL.includes(v.stage) : EDITABLE.includes(v.stage))) throw new HttpError(409, "not_editable");   // submitted / under review / approved / published cannot be edited
    if (set.version_code !== undefined && db.prepare("SELECT 1 FROM app_versions WHERE app_id=? AND version_code=? AND id<>?").get(v.app_id, set.version_code, v.id)) return { status: 409, body: { error: "validation", fields: { versionCode: "taken" } } };
    if (set.version !== undefined && db.prepare("SELECT 1 FROM app_versions WHERE app_id=? AND version=? AND id<>?").get(v.app_id, set.version, v.id)) return { status: 409, body: { error: "validation", fields: { version: "taken" } } };
    const cols = Object.keys(set);
    db.prepare(`UPDATE app_versions SET ${cols.map((c) => c + "=?").join(",")} WHERE id=?`).run(...cols.map((c) => set[c]), v.id);
    audit(ctx.user, "dev.version_update", "version:" + v.id, { fields: keys }, ctx.ip);
    return { status: 200, body: { ok: true, version: devVersion(db.prepare("SELECT * FROM app_versions WHERE id=?").get(v.id)) } };
  });

  /* Replace the build file of an editable release. Same server-side validation as a first upload. */
  route("PUT", "/api/dev/versions/:id/file", async (ctx) => {
    const v = ownVersion(ctx, ctx.params.id);
    if (!EDITABLE.includes(v.stage)) throw new HttpError(409, "not_editable");
    const fileName = path.basename(ctx.query.get("file") || ""), ext = path.extname(fileName).toLowerCase(), isApk = v.platform === "android";
    if (!EXTS.includes(ext) || (isApk ? ext !== ".apk" : ext === ".apk")) return bad({ file: "invalid_type" });
    const up = await storeUpload(ctx);
    const chk = checkStored(up, isApk, v.abis ? v.abis.split(",") : []);
    if (chk.err) return chk.err;
    db.prepare("UPDATE app_versions SET file_key=?, file_name=?, size=?, sha256=?, detected_abis=? WHERE id=?").run(up.key, fileName, up.size, up.sha256, chk.detected.join(","), v.id);
    removeFiles([v.file_key], []);
    audit(ctx.user, "dev.version_file", "version:" + v.id, { size: up.size }, ctx.ip);
    return { status: 200, body: { ok: true, version: devVersion(db.prepare("SELECT * FROM app_versions WHERE id=?").get(v.id)) } };
  }, { raw: true });

  route("POST", "/api/dev/versions/:id/submit", async (ctx) => {
    const v = ownVersion(ctx, ctx.params.id);
    if (!EDITABLE.includes(v.stage)) throw new HttpError(409, "not_submittable");   // draft, changes requested and rejected releases (re)submit
    emailGate(ctx.user);
    if (v.app_status === "suspended") throw new HttpError(403, "app_suspended");
    if (!fs.existsSync(path.join(uploadDir, path.basename(v.file_key)))) throw new HttpError(410, "file_missing");
    setStage(v.id, "submitted", { submitted_at: now(), reject_reason: null });
    event(v.id, ctx.user, "submitted");
    if (v.app_status === "draft" || v.app_status === "rejected") db.prepare("UPDATE apps SET status='pending', updated_at=? WHERE id=?").run(now(), v.app_id);
    audit(ctx.user, "dev.version_submit", "version:" + v.id, null, ctx.ip);
    return { status: 200, body: { ok: true, stage: "submitted" } };
  });

  route("POST", "/api/dev/versions/:id/withdraw", async (ctx) => {
    const v = ownVersion(ctx, ctx.params.id);
    if (!["submitted", "under_review"].includes(v.stage)) throw new HttpError(409, "not_withdrawable");
    setStage(v.id, "draft", { assigned_to: null });
    event(v.id, ctx.user, "withdrawn");
    audit(ctx.user, "dev.version_withdraw", "version:" + v.id, null, ctx.ip);
    return { status: 200, body: { ok: true, stage: "draft" } };
  });

  route("DELETE", "/api/dev/versions/:id", async (ctx) => {
    const v = ownVersion(ctx, ctx.params.id);
    if (!EDITABLE.includes(v.stage)) throw new HttpError(409, "not_deletable");   // submitted, approved and published releases keep their audit trail
    db.prepare("DELETE FROM app_versions WHERE id=?").run(v.id);
    removeFiles([v.file_key], []);
    audit(ctx.user, "dev.version_delete", "version:" + v.id, { version: v.version }, ctx.ip);
    return { status: 200, body: { ok: true } };
  });

  route("GET", "/api/dev/versions/:id/history", async (ctx) => {
    const v = ownVersion(ctx, ctx.params.id);
    const feedback = db.prepare("SELECT action, note, created_at at FROM version_events WHERE version_id=? AND internal=0 ORDER BY id").all(v.id);   // internal moderator notes are never exposed here
    return { status: 200, body: { stage: v.stage, rejectReason: v.reject_reason, feedback } };
  });

  /* publish an APPROVED release (developer-controlled go-live, or by an admin) */
  function publish(v, actor, byAdmin) {
    db.exec("BEGIN");
    try {
      setStage(v.id, "published", { published_at: now() });
      db.prepare("UPDATE apps SET status='approved', ever_published=1, updated_at=? WHERE id=?").run(now(), v.app_id);
      event(v.id, actor, "published");
      db.exec("COMMIT");
    } catch (e) { db.exec("ROLLBACK"); throw e; }
    for (const w of db.prepare("SELECT user_id FROM wishlist WHERE app_id=?").all(v.app_id)) notify(w.user_id, "app.updated", { name: v.app_name, slug: v.app_slug, version: v.version });   // update alerts for wishlisted apps
    if (byAdmin && actor.id !== v.developer_id) notify(v.developer_id, "app.published", { name: v.app_name, version: v.version });
  }
  const doPublish = (ctx) => {
    const v = ownVersion(ctx, ctx.params.id);
    if (v.stage !== "approved") throw new HttpError(409, "not_approved");   // only an approved release can go live
    if (v.app_status === "suspended") throw new HttpError(403, "app_suspended");
    publish(v, ctx.user, ctx.user.role === "admin");
    audit(ctx.user, "release.publish", "version:" + v.id, { app: v.app_slug }, ctx.ip);
    return { status: 200, body: { ok: true, stage: "published" } };
  };
  route("POST", "/api/dev/versions/:id/publish", async (ctx) => doPublish(ctx));
  route("POST", "/api/admin/versions/:id/publish", async (ctx) => { requireRole(ctx, ["admin"]); return doPublish(ctx); });   // moderators can never publish

  route("POST", "/api/admin/versions/:id/unpublish", async (ctx) => {
    const actor = requireRole(ctx, ["admin"]);
    const reason = ctx.body.reason == null ? "" : str(ctx.body.reason, 0, 500);
    if (reason === undefined || reason.length < 3) return bad({ reason: "required" });
    const v = db.prepare("SELECT v.*, a.developer_id, a.name app_name, a.slug app_slug FROM app_versions v JOIN apps a ON a.id=v.app_id WHERE v.id=?").get(Number(ctx.params.id));
    if (!v) throw new HttpError(404, "not_found");
    if (v.stage !== "published") throw new HttpError(409, "not_published");
    setStage(v.id, "approved");
    if (!db.prepare("SELECT 1 FROM app_versions WHERE app_id=? AND status='approved'").get(v.app_id)) db.prepare("UPDATE apps SET status='pending', updated_at=? WHERE id=? AND status='approved'").run(now(), v.app_id);
    event(v.id, actor, "unpublished", reason);
    notify(v.developer_id, "app.unpublished", { name: v.app_name, version: v.version, reason });
    audit(actor, "admin.version_unpublish", "version:" + v.id, { app: v.app_slug, reason }, ctx.ip);
    return { status: 200, body: { ok: true, stage: "approved" } };
  });

  /* ---------------- media ---------------- */
  route("PUT", "/api/dev/apps/:id/media", async (ctx) => {
    const a = ownApp(ctx, ctx.params.id), kind = ctx.query.get("kind"), spec = MEDIA[kind];
    if (!spec) return bad({ kind: "invalid" });
    if (a.status === "suspended") throw new HttpError(403, "app_suspended");
    const body = await readBody(ctx.req, spec.max);   // 413 above the size limit
    const info = imageInfo(body);
    if (!info) return bad({ file: "invalid_image" });   // real bytes must be PNG/JPEG; SVG/HTML/GIF/truncated files are rejected
    if (kind === "icon" && info.width !== info.height) return bad({ file: "not_square" });
    if (Math.min(info.width, info.height) < spec.min || Math.max(info.width, info.height) > spec.maxSide) return bad({ file: "bad_dimensions" });
    if (kind === "screenshot") {
      const ratio = info.width / info.height;
      if (ratio > 3 || ratio < 1 / 3) return bad({ file: "bad_dimensions" });
      if (db.prepare("SELECT COUNT(*) c FROM app_media WHERE app_id=? AND kind='screenshot'").get(a.id).c >= spec.maxCount) throw new HttpError(409, "too_many");
    }
    const key = crypto.randomBytes(16).toString("hex") + "." + info.ext;
    fs.writeFileSync(path.join(mediaDir, key), body, { mode: 0o600, flag: "wx" });
    let old = [];
    if (kind === "icon") { old = db.prepare("SELECT file_key FROM app_media WHERE app_id=? AND kind='icon'").all(a.id); db.prepare("DELETE FROM app_media WHERE app_id=? AND kind='icon'").run(a.id); }
    const pos = kind === "screenshot" ? (db.prepare("SELECT COALESCE(MAX(position),0)+1 p FROM app_media WHERE app_id=? AND kind='screenshot'").get(a.id).p) : 0;
    const r = db.prepare("INSERT INTO app_media(app_id,kind,file_key,mime,width,height,size,position) VALUES (?,?,?,?,?,?,?,?)").run(a.id, kind, key, info.mime, info.width, info.height, body.length, pos);
    removeFiles([], old.map((o) => o.file_key));
    touchApp(a.id);
    const id = Number(r.lastInsertRowid);
    audit(ctx.user, "dev.media_upload", "app:" + a.id, { kind, id }, ctx.ip);
    return { status: 201, body: { media: { id, kind, url: "/api/media/" + id, width: info.width, height: info.height } } };
  }, { raw: true });

  route("PUT", "/api/dev/apps/:id/media/order", async (ctx) => {
    const a = ownApp(ctx, ctx.params.id), ids = ctx.body.ids;
    const have = db.prepare("SELECT id FROM app_media WHERE app_id=? AND kind='screenshot'").all(a.id).map((r) => r.id);
    if (!Array.isArray(ids) || !ids.every((x) => Number.isInteger(x) && have.includes(x)) || new Set(ids).size !== ids.length) return bad({ ids: "invalid" });
    ids.forEach((id, i) => db.prepare("UPDATE app_media SET position=? WHERE id=?").run(i + 1, id));
    return { status: 200, body: { ok: true } };
  });

  route("DELETE", "/api/dev/media/:id", async (ctx) => {
    const u = requireDev(ctx);
    const m = db.prepare("SELECT m.*, a.developer_id FROM app_media m JOIN apps a ON a.id=m.app_id WHERE m.id=?").get(Number(ctx.params.id));
    if (!m || (m.developer_id !== u.id && u.role !== "admin")) throw new HttpError(404, "not_found");
    db.prepare("DELETE FROM app_media WHERE id=?").run(m.id);
    removeFiles([], [m.file_key]);
    return { status: 200, body: { ok: true } };
  });

  /* ---------------- moderation: queue, claim, notes, decisions ---------------- */
  route("GET", "/api/admin/submissions", async (ctx) => {
    const u = requireRole(ctx, ["admin", "moderator"]);
    const rows = db.prepare("SELECT v.id versionId, v.version, v.version_code versionCode, v.min_sdk minSdk, v.abis, v.size, v.sha256, v.stage, v.assigned_to assignedTo, COALESCE(v.submitted_at,v.created_at) createdAt, a.id appId, a.slug, a.name, a.category, a.description, u.name developer, COALESCE(p.verified,0) developerVerified, s.name assignedName FROM app_versions v JOIN apps a ON a.id=v.app_id JOIN users u ON u.id=a.developer_id LEFT JOIN developer_profiles p ON p.user_id=a.developer_id LEFT JOIN users s ON s.id=v.assigned_to WHERE v.stage IN ('submitted','under_review') ORDER BY v.id").all();
    const list = rows.filter((r) => u.role === "admin" || !r.assignedTo || r.assignedTo === u.id).map((r) => Object.assign(r, { mine: r.assignedTo === u.id }));   // a moderator never sees tasks assigned to someone else
    return { status: 200, body: { submissions: list } };
  });

  function staffVersion(ctx, id) {
    const u = requireRole(ctx, ["admin", "moderator"]);
    const v = db.prepare("SELECT v.*, a.developer_id, a.name app_name, a.slug app_slug, a.status app_status FROM app_versions v JOIN apps a ON a.id=v.app_id WHERE v.id=?").get(Number(id));
    if (!v) throw new HttpError(404, "not_found");
    if (u.role === "moderator" && v.assigned_to && v.assigned_to !== u.id) throw new HttpError(403, "assigned_to_other");   // moderators only touch their own assigned tasks
    return v;
  }
  route("GET", "/api/admin/versions/:id", async (ctx) => {
    const v = staffVersion(ctx, ctx.params.id);
    const a = db.prepare("SELECT a.*, COALESCE(p.display_name,u.name) dev_name, COALESCE(p.verified,0) dev_verified FROM apps a JOIN users u ON u.id=a.developer_id LEFT JOIN developer_profiles p ON p.user_id=a.developer_id WHERE a.id=?").get(v.app_id);
    const events = db.prepare("SELECT e.id, e.action, e.note, e.internal, e.created_at at, u.name actor, u.role actorRole FROM version_events e LEFT JOIN users u ON u.id=e.actor_id WHERE e.version_id=? ORDER BY e.id").all(v.id);
    const md = mediaOf(a.id);
    return { status: 200, body: { version: devVersion(v), assignedTo: v.assigned_to, events,
      app: { id: a.id, slug: a.slug, name: a.name, shortDesc: a.short_desc || "", description: a.description, category: a.category, status: a.status, tags: tagsOf(a.id), features: a.features ? JSON.parse(a.features) : [], developer: a.dev_name, developerVerified: !!a.dev_verified, icon: md.icon ? "/api/media/" + md.icon.id : null, screenshots: md.screenshots.map((m) => "/api/media/" + m.id) } } };
  });

  route("POST", "/api/admin/versions/:id/claim", async (ctx) => {
    const v = staffVersion(ctx, ctx.params.id), u = ctx.user;
    if (!["submitted", "under_review"].includes(v.stage)) throw new HttpError(409, "not_reviewable");
    if (v.assigned_to && v.assigned_to !== u.id && u.role !== "admin") throw new HttpError(409, "already_claimed");
    setStage(v.id, "under_review", { assigned_to: u.id });
    event(v.id, u, "claimed", null, true);
    audit(u, "mod.version_claim", "version:" + v.id, null, ctx.ip);
    return { status: 200, body: { ok: true, stage: "under_review" } };
  });
  route("POST", "/api/admin/versions/:id/release", async (ctx) => {
    const v = staffVersion(ctx, ctx.params.id), u = ctx.user;
    if (v.stage !== "under_review") throw new HttpError(409, "not_claimed");
    if (v.assigned_to !== u.id && u.role !== "admin") throw new HttpError(403, "assigned_to_other");
    setStage(v.id, "submitted", { assigned_to: null });
    event(v.id, u, "released", null, true);
    return { status: 200, body: { ok: true, stage: "submitted" } };
  });
  route("POST", "/api/admin/versions/:id/note", async (ctx) => {
    const v = staffVersion(ctx, ctx.params.id), note = str(ctx.body.note, 1, 1000);
    if (!note) return bad({ note: "required" });
    event(v.id, ctx.user, "note", note, true);   // internal: never shown to developers
    return { status: 201, body: { ok: true } };
  });

  route("POST", "/api/admin/versions/:id/review", async (ctx) => {
    const v = staffVersion(ctx, ctx.params.id), actor = ctx.user;
    const decision = ctx.body.decision, reason = ctx.body.reason == null ? "" : str(ctx.body.reason, 0, 500);
    if (!["approve", "reject", "request_changes"].includes(decision)) return bad({ decision: "invalid" });
    if (reason === undefined) return bad({ reason: "invalid" });
    if (decision !== "approve" && reason.length < 3) return bad({ reason: "required" });
    if (!["submitted", "under_review"].includes(v.stage)) throw new HttpError(409, "already_reviewed");
    let published = false;
    db.exec("BEGIN");
    try {
      const claim = v.assigned_to ? {} : { assigned_to: actor.id };   // whoever decides is recorded as the reviewer
      if (decision === "approve") {
        const live = !!v.auto_publish && v.app_status !== "suspended";
        if (live) {
          setStage(v.id, "published", Object.assign({ published_at: now() }, claim)); published = true;
          db.prepare("UPDATE apps SET status='approved', ever_published=1, updated_at=? WHERE id=?").run(now(), v.app_id);
        } else setStage(v.id, "approved", claim);
        event(v.id, actor, "approved", reason || null);
        if (published) event(v.id, actor, "published");
      } else if (decision === "reject") {
        setStage(v.id, "rejected", Object.assign({ reject_reason: reason }, claim));
        if (!db.prepare("SELECT 1 FROM app_versions WHERE app_id=? AND status='approved'").get(v.app_id)) db.prepare("UPDATE apps SET status='rejected', updated_at=? WHERE id=? AND status<>'suspended'").run(now(), v.app_id);
        event(v.id, actor, "rejected", reason);
      } else {
        setStage(v.id, "changes_requested", claim);
        event(v.id, actor, "changes_requested", reason);
      }
      const kind = decision === "approve" ? "app.approved" : decision === "reject" ? "app.rejected" : "app.changes_requested";
      notify(v.developer_id, kind, { name: v.app_name, version: v.version, reason, published });
      db.exec("COMMIT");
    } catch (e) { db.exec("ROLLBACK"); throw e; }
    if (published) for (const w of db.prepare("SELECT user_id FROM wishlist WHERE app_id=?").all(v.app_id)) notify(w.user_id, "app.updated", { name: v.app_name, slug: v.app_slug, version: v.version });
    audit(actor, "mod.version_" + decision, "version:" + v.id, { app: v.app_slug, reason }, ctx.ip);
    return { status: 200, body: { ok: true, stage: db.prepare("SELECT stage FROM app_versions WHERE id=?").get(v.id).stage } };
  });

  return { parseMeta, applyMeta, appFull, removeAppFiles, mediaOf };
}
module.exports = { register, normTags, normFeatures };
