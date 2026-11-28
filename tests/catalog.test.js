"use strict";
const test = require("node:test");
const assert = require("node:assert");
const os = require("os"), path = require("path"), fs = require("fs"), crypto = require("crypto");

process.env.ADMIN_EMAIL = "boss@pitara.test";
process.env.ADMIN_PASSWORD = "BossPassword123";
process.env.MAX_UPLOAD_MB = "1";
const { createApp } = require("../server/app");

let app, base, uploadDirT;
test.before(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pitara-cat-"));
  uploadDirT = path.join(dir, "up");
  app = createApp({ dbPath: path.join(dir, "t.db"), uploadDir: uploadDirT });
  await new Promise((r) => app.server.listen(0, r));
  base = "http://127.0.0.1:" + app.server.address().port;
});
test.after(() => app.close());

function client() {
  let cookie = "";
  return async function call(method, url, body, opts) {
    opts = opts || {};
    const headers = { "X-Requested-With": "pitara" };
    if (body !== undefined && !opts.raw) headers["Content-Type"] = "application/json";
    if (cookie) headers.Cookie = cookie;
    const r = await fetch(base + url, { method, headers, body: opts.raw ? body : body !== undefined ? JSON.stringify(body) : undefined });
    const sc = r.headers.get("set-cookie");
    if (sc) cookie = sc.split(";")[0].endsWith("=") ? "" : sc.split(";")[0];
    const ct = r.headers.get("content-type") || "";
    const data = ct.includes("json") ? await r.json() : Buffer.from(await r.arrayBuffer());
    return { status: r.status, body: data, headers: r.headers };
  };
}
const zlib = require("zlib");
/* minimal "stored" ZIP writer so tests can build structurally valid fake APKs */
function makeZip(entries) {
  const locals = [], centrals = []; let off = 0;
  for (const [name, data] of entries) {
    const n = Buffer.from(name), crc = zlib.crc32(data) >>> 0;
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, n, data); centrals.push(ch, n); off += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(centrals), eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10); eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, eocd]);
}
const makeApk = (extra) => makeZip([["AndroidManifest.xml", crypto.randomBytes(300)], ["classes.dex", crypto.randomBytes(2000)], ["resources.arsc", crypto.randomBytes(500)], ...(extra || [])]);
const FILE = makeApk([["lib/arm64-v8a/libx.so", crypto.randomBytes(800)]]);
const Q = (ver, code) => `version=${ver}&versionCode=${code}&minSdk=26&abis=arm64-v8a,armeabi-v7a&file=pals.apk`;
const sha = crypto.createHash("sha256").update(FILE).digest("hex");
let dev, admin, mod, user, appId, slug, versionId;

test("setup: developer, admin, moderator, user sessions", async () => {
  dev = client(); user = client(); admin = client(); mod = client();
  assert.strictEqual((await dev("POST", "/api/auth/register", { email: "dev@x.com", password: "devpassword1", name: "Dev", role: "developer" })).body.user.role, "developer");
  assert.strictEqual((await user("POST", "/api/auth/register", { email: "u@x.com", password: "userpassword1", name: "U" })).status, 201);
  assert.strictEqual((await admin("POST", "/api/auth/login", { email: "boss@pitara.test", password: "BossPassword123" })).status, 200);
  const m = client();
  const reg = await m("POST", "/api/auth/register", { email: "mod@x.com", password: "modpassword1", name: "Mod" });
  await admin("PATCH", "/api/admin/users/" + reg.body.user.id, { role: "moderator" });
  assert.strictEqual((await mod("POST", "/api/auth/login", { email: "mod@x.com", password: "modpassword1" })).status, 200);
});

test("permissions: user cannot use developer or admin endpoints; visitors cannot either", async () => {
  assert.strictEqual((await user("POST", "/api/dev/apps", { name: "Nope App", category: "tools", description: "ten chars or more" })).status, 403);
  assert.strictEqual((await user("GET", "/api/admin/submissions")).status, 403);
  assert.strictEqual((await client()("GET", "/api/admin/analytics")).status, 401);
  assert.strictEqual((await mod("PATCH", "/api/admin/developers/1", { verified: true })).status, 403);   // moderators can't verify developers
});

test("developer creates app (validated) and uploads a version", async () => {
  let r = await dev("POST", "/api/dev/apps", { name: "x", category: "bogus", description: "short" });
  assert.strictEqual(r.status, 400);
  r = await dev("POST", "/api/dev/apps", { name: "Pixel Pals", category: "games", description: "A cozy game about pixel pets.", descLang: "en" });
  assert.strictEqual(r.status, 201);
  appId = r.body.app.id; slug = r.body.app.slug;
  assert.strictEqual(slug, "pixel-pals");
  assert.strictEqual((await dev("PUT", `/api/dev/apps/${appId}/versions?version=1.0.0&file=evil.php&versionCode=1&minSdk=26&abis=arm64-v8a`, FILE, { raw: true })).status, 400);   // type allow-list
  r = await dev("PUT", `/api/dev/apps/${appId}/versions?${Q("1.0.0", 1)}`, FILE, { raw: true });
  assert.strictEqual(r.status, 201);
  versionId = r.body.version.id;
  assert.strictEqual((await dev("PUT", `/api/dev/apps/${appId}/versions?${Q("1.0.0", 1)}`, FILE, { raw: true })).status, 409);   // duplicate version
  const big = Buffer.alloc(1024 * 1024 + 10);
  assert.strictEqual((await dev("PUT", `/api/dev/apps/${appId}/versions?version=9.9.9&file=big.zip`, big, { raw: true })).status, 413);
});

test("unapproved apps are invisible and undownloadable; other developers cannot touch them", async () => {
  assert.strictEqual((await client()("GET", "/api/apps")).body.apps.length, 0);
  assert.strictEqual((await client()("GET", "/api/apps/" + slug)).status, 404);
  assert.strictEqual((await client()("GET", "/api/download/" + versionId)).status, 404);
  const other = client();
  await other("POST", "/api/auth/register", { email: "d2@x.com", password: "devpassword2", name: "D2", role: "developer" });
  assert.strictEqual((await other("PATCH", "/api/dev/apps/" + appId, { description: "hijacked description" })).status, 404);
});

test("moderation: pending queue, reject needs reason + notifies, approve publishes", async () => {
  let r = await mod("GET", "/api/admin/submissions");
  assert.strictEqual(r.body.submissions.length, 1);
  assert.strictEqual((await mod("POST", `/api/admin/versions/${versionId}/review`, { decision: "reject" })).status, 400);
  assert.strictEqual((await mod("POST", `/api/admin/versions/${versionId}/review`, { decision: "approve" })).status, 200);
  assert.strictEqual((await mod("POST", `/api/admin/versions/${versionId}/review`, { decision: "approve" })).status, 409);
  const notes = (await dev("GET", "/api/me/notifications")).body.notifications;
  assert.strictEqual(notes[0].kind, "app.approved");
  r = await client()("GET", "/api/apps?q=pixel&cat=games");
  assert.strictEqual(r.body.apps[0].slug, slug);
  assert.strictEqual(r.body.apps[0].latest.sha256, sha);
});

test("download: real bytes, checksum header matches, tracking + history", async () => {
  const r = await user("GET", "/api/download/" + versionId);
  assert.strictEqual(r.status, 200);
  assert.ok(Buffer.compare(r.body, FILE) === 0);
  assert.strictEqual(r.headers.get("x-checksum-sha256"), sha);
  assert.strictEqual(crypto.createHash("sha256").update(r.body).digest("hex"), sha);
  assert.strictEqual((await client()("GET", "/api/download/" + versionId)).status, 200);   // visitors can download
  assert.strictEqual((await user("GET", "/api/me/downloads")).body.downloads[0].slug, slug);
  assert.strictEqual((await dev("GET", "/api/dev/analytics")).body.apps[0].downloads, 2);
  assert.strictEqual((await admin("GET", "/api/admin/analytics")).body.downloads, 2);
});

test("wishlist, reviews, reports, update alerts", async () => {
  assert.strictEqual((await user("PUT", "/api/me/wishlist/" + slug)).status, 200);
  assert.deepStrictEqual((await user("GET", "/api/me/wishlist")).body.slugs, [slug]);
  assert.strictEqual((await user("POST", `/api/apps/${slug}/reviews`, { rating: 9 })).status, 400);
  assert.strictEqual((await user("POST", `/api/apps/${slug}/reviews`, { rating: 5, body: "Great" })).body.rating.avg, 5);
  assert.strictEqual((await dev("POST", `/api/apps/${slug}/reviews`, { rating: 5 })).status, 403);   // no self-reviews
  assert.strictEqual((await user("POST", `/api/apps/${slug}/report`, { reason: "broken" })).status, 201);
  const rep = (await mod("GET", "/api/admin/reports")).body.reports[0];
  assert.strictEqual((await mod("PATCH", "/api/admin/reports/" + rep.id, { status: "resolved" })).status, 200);
  // new version -> approval -> wishlisted user gets update alert
  const r = await dev("PUT", `/api/dev/apps/${appId}/versions?${Q("1.1.0", 2)}`, FILE, { raw: true });
  await mod("POST", `/api/admin/versions/${r.body.version.id}/review`, { decision: "approve" });
  assert.strictEqual((await user("GET", "/api/me/notifications")).body.notifications[0].kind, "app.updated");
});

test("developer verification + audit log recorded", async () => {
  await dev("PUT", "/api/dev/profile", { displayName: "Tiny Orbit", website: "https://tiny.example" });
  assert.strictEqual((await dev("PUT", "/api/dev/profile", { displayName: "T", website: "javascript:alert(1)" })).status, 400);
  const id = app.db.prepare("SELECT id FROM users WHERE email='dev@x.com'").get().id;
  assert.strictEqual((await admin("PATCH", "/api/admin/developers/" + id, { verified: true })).status, 200);
  assert.strictEqual((await client()("GET", "/api/apps/" + slug)).body.app.developerVerified, true);
  const logs = (await admin("GET", "/api/admin/audit")).body.logs.map((l) => l.action);
  for (const a of ["dev.version_upload", "mod.version_approve", "admin.developer_verify"]) assert.ok(logs.includes(a), a);
});

test("studio: link parsing, manual approval, only approved visible, embed URLs are allow-listed", async () => {
  const { parseVideo } = require("../server/studio");
  assert.strictEqual(parseVideo("http://youtube.com/watch?v=dQw4w9WgXcQ"), null);          // https only
  assert.strictEqual(parseVideo("javascript:alert(1)"), null);
  assert.strictEqual(parseVideo("https://youtu.be/dQw4w9WgXcQ").platform, "youtube");
  assert.strictEqual(parseVideo("https://example.com/v/1").platform, "other");
  assert.strictEqual((await client()("POST", "/api/studio/videos", { url: "https://youtu.be/dQw4w9WgXcQ", title: "Hi", category: "mods" })).status, 401);
  let r = await user("POST", "/api/studio/videos", { url: "https://youtu.be/dQw4w9WgXcQ", title: "Minecraft mod tour", category: "mods" });
  assert.strictEqual(r.body.status, "pending");
  assert.strictEqual((await client()("GET", "/api/studio/videos")).body.videos.length, 0);
  assert.strictEqual((await user("GET", "/api/admin/studio")).status, 403);
  const pend = (await mod("GET", "/api/admin/studio")).body.videos[0];
  assert.strictEqual((await mod("POST", `/api/admin/studio/${pend.id}/review`, { decision: "approve" })).status, 200);
  const v = (await client()("GET", "/api/studio/videos?q=minecraft&cat=mods")).body.videos[0];
  assert.strictEqual(v.embedUrl, "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  assert.strictEqual((await user("POST", "/api/studio/videos", { url: "https://youtu.be/dQw4w9WgXcQ", title: "Dup", category: "mods" })).status, 409);
});

test("APK: structure validated, Android metadata required, ABI/versionCode rules", async () => {
  const d = client();
  await d("POST", "/api/auth/register", { email: "apk@x.com", password: "devpassword3", name: "ApkDev", role: "developer" });
  const a = (await d("POST", "/api/dev/apps", { name: "Apk Test App", category: "tools", description: "An app used by tests only." })).body.app;
  const up = (q, body) => d("PUT", `/api/dev/apps/${a.id}/versions?${q}`, body, { raw: true });
  assert.strictEqual((await up("version=1.0&file=a.apk", FILE)).status, 400);                                              // missing Android metadata
  let r = await up(Q("1.0", 1), crypto.randomBytes(5000));                                                                  // random bytes are not an APK
  assert.strictEqual(r.body.fields.file, "invalid_apk");
  r = await up(Q("1.0", 1), makeZip([["readme.txt", Buffer.from("hello hello hello hello hello hello hello hello hello hello hello hello hello")]]));   // zip, but not an APK
  assert.strictEqual(r.body.fields.file, "invalid_apk");
  r = await up("version=1.0&versionCode=1&minSdk=26&abis=arm64-v8a&file=a.apk", makeApk([["lib/x86_64/libx.so", Buffer.alloc(900)]]));  // native lib ABI not declared
  assert.strictEqual(r.body.fields.abis, "mismatch");
  assert.strictEqual((await up("version=1.0&versionCode=1&minSdk=26&abis=mips&file=a.apk", FILE)).status, 400);           // unknown ABI
  r = await up(Q("1.0", 1), FILE);
  assert.strictEqual(r.status, 201); assert.deepStrictEqual(r.body.version.detectedAbis, ["arm64-v8a"]);
  assert.strictEqual((await up(Q("1.1", 1), FILE)).status, 409);                                                            // duplicate versionCode
  const row = app.db.prepare("SELECT status FROM app_versions WHERE id=?").get(r.body.version.id);
  assert.strictEqual(row.status, "pending");
  assert.strictEqual((await client()("GET", "/api/download/" + r.body.version.id)).status, 404);                           // pending APK is not downloadable
});

test("download: APK media type, Range/resume, availability probe, no double counting, missing file", async () => {
  const c = client();
  const dl = (h, q) => fetch(`${base}/api/download/${versionId}${q || ""}`, { headers: h || {} });
  const before = app.db.prepare("SELECT downloads d FROM app_versions WHERE id=?").get(versionId).d;
  let r = await dl({ Range: "bytes=0-99" });
  assert.strictEqual(r.status, 206);
  assert.strictEqual(r.headers.get("content-type"), "application/vnd.android.package-archive");
  assert.strictEqual(r.headers.get("content-range"), `bytes 0-99/${FILE.length}`);
  assert.ok(r.headers.get("content-disposition").startsWith("attachment;"));
  const first = Buffer.from(await r.arrayBuffer());
  r = await dl({ Range: "bytes=100-" });                                       // resume
  assert.strictEqual(r.status, 206);
  const rest = Buffer.from(await r.arrayBuffer());
  assert.ok(Buffer.compare(Buffer.concat([first, rest]), FILE) === 0);
  assert.strictEqual(app.db.prepare("SELECT downloads d FROM app_versions WHERE id=?").get(versionId).d, before + 1);   // resume not counted
  assert.strictEqual((await dl({ Range: "bytes=999999999-" })).status, 416);
  r = await dl({}, "?check=1");
  assert.strictEqual(r.status, 204);
  assert.strictEqual(app.db.prepare("SELECT downloads d FROM app_versions WHERE id=?").get(versionId).d, before + 1);   // probe not counted
  const key = app.db.prepare("SELECT file_key k FROM app_versions WHERE id=?").get(versionId).k;
  const f = path.join(uploadDirT, key); fs.renameSync(f, f + ".gone");
  assert.strictEqual((await dl({}, "?check=1")).status, 410);                    // file missing -> clean error, not a fake success
  fs.renameSync(f + ".gone", f);
});
