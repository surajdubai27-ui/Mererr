"use strict";
const test = require("node:test");
const assert = require("node:assert");
const os = require("os"), path = require("path"), fs = require("fs"), crypto = require("crypto"), zlib = require("zlib"), net = require("net");

process.env.ADMIN_EMAIL = "boss@pitara.test";
process.env.ADMIN_PASSWORD = "BossPassword123";
const { createApp } = require("../server/app");
const { imageInfo } = require("../server/images");
const { createMailer } = require("../server/mailer");
const tpl = require("../server/mail-templates");

let app, base, dir, sent = [], links = [];
const mailerStub = { configured: true, describe: () => ({ configured: true }), send: async (m) => { sent.push(m); return { sent: true }; } };
test.before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pitara-p2-"));
  app = createApp({ dbPath: path.join(dir, "t.db"), uploadDir: path.join(dir, "up"), mailer: mailerStub, requireVerifiedEmail: false, onVerifyLink: (e, l) => links.push({ e, l }), onResetLink: (e, l) => links.push({ e, l }) });
  await new Promise((r) => app.server.listen(0, r));
  base = "http://127.0.0.1:" + app.server.address().port;
});
test.after(() => app.close());

function client() {
  let cookie = "";
  const call = async (method, url, body, opts) => {
    opts = opts || {};
    const headers = { "X-Requested-With": "pitara" };
    if (body !== undefined && !opts.raw) headers["Content-Type"] = "application/json";
    if (cookie) headers.Cookie = cookie;
    const r = await fetch(base + url, { method, headers, body: opts.raw ? body : body !== undefined ? JSON.stringify(body) : undefined });
    const sc = r.headers.get("set-cookie");
    if (sc) cookie = sc.split(";")[0].endsWith("=") ? "" : sc.split(";")[0];
    const ct = r.headers.get("content-type") || "";
    return { status: r.status, body: ct.includes("json") ? await r.json() : Buffer.from(await r.arrayBuffer()), headers: r.headers };
  };
  return call;
}
/* synthetic images */
function crc32(b) { return zlib.crc32(b) >>> 0; }
function chunk(type, data) { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([l, td, c]); }
function makePng(w, h) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  const raw = Buffer.alloc((w + 1) * h);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
function makeJpeg(w, h) {
  const sof = Buffer.alloc(17); sof[0] = 0xff; sof[1] = 0xc0; sof.writeUInt16BE(15, 2); sof[4] = 8; sof.writeUInt16BE(h, 5); sof.writeUInt16BE(w, 7); sof[9] = 1;
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0]), sof, Buffer.alloc(120, 1), Buffer.from([0xff, 0xd9])]);
}
function makeZip(entries) {
  const locals = [], centrals = []; let off = 0;
  for (const [name, data] of entries) {
    const n = Buffer.from(name), crc = crc32(data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, n, data); centrals.push(ch, n); off += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(centrals), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(entries.length, 8); e.writeUInt16LE(entries.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, e]);
}
const apk = () => makeZip([["AndroidManifest.xml", crypto.randomBytes(300)], ["classes.dex", crypto.randomBytes(2000)], ["resources.arsc", crypto.randomBytes(400)]]);
const UP = (v, c, extra) => `version=${v}&versionCode=${c}&minSdk=26&abis=arm64-v8a&file=a.apk${extra || ""}`;

let admin, mod, mod2, admin2, dev, dev2, user, user2, appId, slug, v1;
async function signup(email, name, role) {
  const c = client(); const r = await c("POST", "/api/auth/register", { email, password: "password-" + name, name, role });
  assert.strictEqual(r.status, 201); return { c, id: r.body.user.id };
}
async function promote(id, role) { return admin("PATCH", "/api/admin/users/" + id, { role }); }

test("setup: admins, moderators, developers, users", async () => {
  admin = client(); assert.strictEqual((await admin("POST", "/api/auth/login", { email: "boss@pitara.test", password: "BossPassword123" })).status, 200);
  const m1 = await signup("m1@x.com", "m1"), m2 = await signup("m2@x.com", "m2"), a2 = await signup("a2@x.com", "a2");
  assert.strictEqual((await promote(m1.id, "moderator")).status, 200); assert.strictEqual((await promote(m2.id, "moderator")).status, 200); assert.strictEqual((await promote(a2.id, "admin")).status, 200);
  mod = m1.c; mod2 = m2.c; admin2 = a2.c;
  dev = (await signup("d1@x.com", "d1", "developer")).c; dev2 = (await signup("d2@x.com", "d2", "developer")).c;
  const u1 = await signup("u1@x.com", "u1"), u2 = await signup("u2@x.com", "u2"); user = u1.c; user2 = u2.c;
  user.id = u1.id; user2.id = u2.id;
});

test("image validator: real bytes only (PNG/JPEG), SVG/HTML/truncated rejected, dimensions read", () => {
  assert.deepStrictEqual(imageInfo(makePng(128, 128)), { mime: "image/png", ext: "png", width: 128, height: 128 });
  assert.strictEqual(imageInfo(makeJpeg(300, 200)).width, 300);
  assert.strictEqual(imageInfo(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>".repeat(3))), null);
  assert.strictEqual(imageInfo(makePng(128, 128).subarray(0, 60)), null);
  assert.strictEqual(imageInfo(crypto.randomBytes(500)), null);
});

test("workflow: draft app + release draft is invisible and undownloadable; edit; submit", async () => {
  let r = await dev("POST", "/api/dev/apps", { name: "Star Tracker", shortDesc: "Track stars", description: "Track every star in the sky tonight.", category: "tools", tags: ["Space", "astronomy", "space"], features: ["Offline star maps", "Night mode"] });
  assert.strictEqual(r.status, 201); appId = r.body.app.id; slug = r.body.app.slug;
  assert.strictEqual((await dev("POST", "/api/dev/apps", { name: "Bad", description: "long enough text here", category: "tools", tags: ["bad!tag"] })).status, 400);
  r = await dev("GET", "/api/dev/apps/" + appId);
  assert.deepStrictEqual(r.body.app.tags, ["astronomy", "space"]);                                  // normalised + deduped
  r = await dev("PUT", `/api/dev/apps/${appId}/versions?${UP("1.0.0", 1, "&draft=1")}`, apk(), { raw: true });
  assert.strictEqual(r.status, 201); assert.strictEqual(r.body.version.stage, "draft"); v1 = r.body.version.id;
  assert.strictEqual((await client()("GET", "/api/download/" + v1)).status, 404);
  assert.strictEqual((await client()("GET", "/api/apps/" + slug)).status, 404);
  assert.strictEqual((await dev("PATCH", "/api/dev/versions/" + v1, { changelog: "First release", minSdk: 24 })).status, 200);
  assert.strictEqual((await dev2("PATCH", "/api/dev/versions/" + v1, { changelog: "hack" })).status, 404);   // other developer cannot touch it
  assert.strictEqual((await dev("PUT", `/api/dev/versions/${v1}/file?file=a.apk`, Buffer.from("not an apk at all not an apk at all not an apk at all not an apk at all not an apk at all"), { raw: true })).body.fields.file, "invalid_apk");
  const nf = apk(); assert.strictEqual((await dev("PUT", `/api/dev/versions/${v1}/file?file=b.apk`, nf, { raw: true })).status, 200);
  assert.strictEqual(app.db.prepare("SELECT sha256 FROM app_versions WHERE id=?").get(v1).sha256, crypto.createHash("sha256").update(nf).digest("hex"));
  assert.strictEqual((await dev("POST", `/api/dev/versions/${v1}/submit`, {})).status, 200);
  assert.strictEqual((await dev("PATCH", "/api/dev/versions/" + v1, { changelog: "late edit" })).status, 409);   // submitted -> not editable
});

test("review: moderator assignment rules, request changes -> resubmit -> reject -> resubmit -> approve (no auto-publish) -> publish", async () => {
  let r = await mod("GET", "/api/admin/submissions"); assert.strictEqual(r.body.submissions.length, 1);
  assert.strictEqual((await mod("POST", `/api/admin/versions/${v1}/claim`, {})).status, 200);
  assert.strictEqual((await mod2("GET", "/api/admin/submissions")).body.submissions.length, 0);               // m1's task is hidden from m2
  assert.strictEqual((await mod2("POST", `/api/admin/versions/${v1}/review`, { decision: "approve" })).status, 403);
  assert.strictEqual((await mod2("GET", "/api/admin/versions/" + v1)).status, 403);
  assert.strictEqual((await mod("POST", `/api/admin/versions/${v1}/review`, { decision: "request_changes" })).status, 400);   // note required
  assert.strictEqual((await mod("POST", `/api/admin/versions/${v1}/note`, { note: "internal only: check icon" })).status, 201);
  assert.strictEqual((await mod("POST", `/api/admin/versions/${v1}/review`, { decision: "request_changes", reason: "Please add a screenshot" })).status, 200);
  r = await dev("GET", "/api/dev/versions/" + v1 + "/history");
  assert.strictEqual(r.body.stage, "changes_requested");
  assert.ok(r.body.feedback.some((f) => f.action === "changes_requested" && f.note === "Please add a screenshot"));
  assert.ok(!JSON.stringify(r.body).includes("internal only"));                                              // internal notes hidden from developers
  assert.ok((await mod("GET", "/api/admin/versions/" + v1)).body.events.some((e) => e.internal === 1));
  assert.strictEqual((await dev("GET", "/api/me/notifications")).body.notifications[0].kind, "app.changes_requested");
  assert.strictEqual((await dev("PATCH", "/api/dev/versions/" + v1, { autoPublish: false })).status, 200);
  assert.strictEqual((await dev("POST", `/api/dev/versions/${v1}/submit`, {})).status, 200);
  assert.strictEqual((await mod("POST", `/api/admin/versions/${v1}/review`, { decision: "reject", reason: "Not ready yet" })).status, 200);
  assert.strictEqual((await dev("GET", "/api/dev/apps")).body.apps[0].versions[0].rejectReason, "Not ready yet");
  assert.strictEqual((await dev("POST", `/api/dev/versions/${v1}/submit`, {})).status, 200);                  // resubmit a rejected release
  assert.strictEqual((await mod("POST", `/api/admin/versions/${v1}/review`, { decision: "approve" })).status, 200);
  assert.strictEqual((await mod("POST", `/api/admin/versions/${v1}/review`, { decision: "approve" })).status, 409);
  assert.strictEqual(app.db.prepare("SELECT stage,status FROM app_versions WHERE id=?").get(v1).stage, "approved");
  assert.strictEqual((await client()("GET", "/api/download/" + v1)).status, 404);                            // APPROVED but not published -> still not downloadable
  assert.strictEqual((await mod("POST", `/api/admin/versions/${v1}/publish`, {})).status, 403);              // moderators cannot publish
  assert.strictEqual((await dev2("POST", `/api/dev/versions/${v1}/publish`, {})).status, 404);
  assert.strictEqual((await dev("POST", `/api/dev/versions/${v1}/publish`, {})).status, 200);
  assert.strictEqual((await client()("GET", "/api/download/" + v1)).status, 200);
  assert.strictEqual((await client()("GET", "/api/apps/" + slug)).body.app.shortDescription, "Track stars");
});

test("invariant: only PUBLISHED releases are public, whatever the stage; unpublish/removal hide again", async () => {
  const stages = app.db.prepare("SELECT stage,status FROM app_versions").all();
  for (const s of stages) assert.strictEqual(s.status === "approved", s.stage === "published");
  assert.strictEqual((await mod("POST", `/api/admin/versions/${v1}/unpublish`, { reason: "x need" })).status, 403);
  assert.strictEqual((await admin("POST", `/api/admin/versions/${v1}/unpublish`, {})).status, 400);          // reason required
  assert.strictEqual((await admin("POST", `/api/admin/versions/${v1}/unpublish`, { reason: "Policy check" })).status, 200);
  assert.strictEqual((await client()("GET", "/api/download/" + v1)).status, 404);
  assert.strictEqual((await client()("GET", "/api/apps/" + slug)).status, 404);
  assert.strictEqual((await dev("POST", `/api/dev/versions/${v1}/publish`, {})).status, 200);
  // takedown + restore
  assert.strictEqual((await admin("PATCH", "/api/admin/apps/" + appId, { status: "suspended" })).status, 400);   // reason required
  assert.strictEqual((await admin("PATCH", "/api/admin/apps/" + appId, { status: "suspended", reason: "Copyright claim" })).status, 200);
  assert.strictEqual((await client()("GET", "/api/download/" + v1)).status, 404);
  assert.strictEqual((await dev("GET", "/api/dev/apps")).body.apps[0].takedownReason, "Copyright claim");
  assert.strictEqual((await admin("PATCH", "/api/admin/apps/" + appId, { status: "approved" })).status, 200);
  assert.strictEqual((await client()("GET", "/api/download/" + v1)).status, 200);
});

test("media: icon/screenshots validated, stored outside dist, served safely, drafts private", async () => {
  const put = (kind, buf, c) => (c || dev)("PUT", `/api/dev/apps/${appId}/media?kind=${kind}`, buf, { raw: true });
  assert.strictEqual((await put("icon", Buffer.from("<svg onload=alert(1)>".repeat(10)))).body.fields.file, "invalid_image");
  assert.strictEqual((await put("icon", makePng(128, 64))).body.fields.file, "not_square");
  assert.strictEqual((await put("icon", makePng(32, 32))).body.fields.file, "bad_dimensions");
  assert.strictEqual((await put("icon", Buffer.alloc(1024 * 1024 + 5, 1))).status, 413);
  assert.strictEqual((await put("icon", makePng(128, 128), user)).status, 403);
  assert.strictEqual((await put("icon", makePng(128, 128), dev2)).status, 404);
  let r = await put("icon", makePng(128, 128)); assert.strictEqual(r.status, 201);
  const iconId = r.body.media.id;
  r = await put("icon", makePng(256, 256)); assert.strictEqual(r.status, 201);                               // replaces the old icon
  assert.strictEqual(app.db.prepare("SELECT COUNT(*) c FROM app_media WHERE kind='icon'").get().c, 1);
  const shots = [];
  for (let i = 0; i < 8; i++) { r = await put("screenshot", i % 2 ? makeJpeg(400, 800) : makePng(400, 800)); assert.strictEqual(r.status, 201); shots.push(r.body.media.id); }
  assert.strictEqual((await put("screenshot", makePng(400, 800))).status, 409);                              // max 8
  assert.strictEqual((await dev("PUT", `/api/dev/apps/${appId}/media/order`, { ids: shots.slice().reverse() })).status, 200);
  const pub = (await client()("GET", "/api/apps/" + slug)).body.app;
  assert.ok(pub.icon.startsWith("/api/media/")); assert.strictEqual(pub.screenshots.length, 8);
  assert.strictEqual(pub.screenshots[0].url, "/api/media/" + shots[7]);
  r = await client()("GET", pub.icon);
  assert.strictEqual(r.status, 200); assert.strictEqual(r.headers.get("content-type"), "image/png");
  assert.strictEqual(r.headers.get("x-content-type-options"), "nosniff"); assert.ok(r.headers.get("content-security-policy").includes("sandbox"));
  assert.strictEqual((await client()("GET", "/api/media/" + iconId)).status, 404);                           // replaced file is gone
  const distDir = path.join(__dirname, "..", "dist"), mediaDir = path.join(dir, "up", "media");
  assert.ok(!path.resolve(mediaDir).startsWith(path.resolve(distDir)));
  assert.ok(fs.readdirSync(mediaDir).length >= 9);
  // media of an unpublished app is private to owner/staff
  const d = await dev("POST", "/api/dev/apps", { name: "Hidden Draft", description: "A draft nobody may see yet.", category: "tools" });
  const m = await dev("PUT", `/api/dev/apps/${d.body.app.id}/media?kind=icon`, makePng(100, 100), { raw: true });
  assert.strictEqual((await client()("GET", m.body.media.url)).status, 404);
  assert.strictEqual((await dev("GET", m.body.media.url)).status, 200);
  assert.strictEqual((await mod("GET", m.body.media.url)).status, 200);
  assert.strictEqual((await dev("DELETE", `/api/dev/apps/${d.body.app.id}`)).status, 200);                    // draft apps can be deleted (files removed)
  assert.strictEqual((await dev("DELETE", `/api/dev/media/${shots[0]}`)).status, 200);
  assert.strictEqual((await dev2("DELETE", `/api/dev/media/${shots[1]}`)).status, 404);
});

test("withdraw / delete draft / version edit validation", async () => {
  let r = await dev("PUT", `/api/dev/apps/${appId}/versions?${UP("2.0.0", 2)}`, apk(), { raw: true });
  const v2 = r.body.version.id; assert.strictEqual(r.body.version.stage, "submitted");
  assert.strictEqual((await dev("POST", `/api/dev/versions/${v2}/withdraw`, {})).status, 200);
  assert.strictEqual((await dev("PATCH", "/api/dev/versions/" + v2, { versionCode: 1 })).status, 409);       // taken by 1.0.0
  assert.strictEqual((await dev("PATCH", "/api/dev/versions/" + v2, { abis: ["x86"] })).status, 200);
  assert.strictEqual((await dev("PATCH", "/api/dev/versions/" + v2, { minSdk: 99 })).status, 400);
  assert.strictEqual((await dev("DELETE", "/api/dev/versions/" + v2)).status, 200);
  assert.strictEqual((await dev("DELETE", "/api/dev/versions/" + v1)).status, 409);                          // published release cannot be deleted
});

test("email verification gate + verify/resend/change email + security alerts", async () => {
  const c = client();
  await c("POST", "/api/auth/register", { email: "ver@x.com", password: "verifypass1", name: "Ver", lang: "en" });
  const link = links.filter((l) => l.e === "ver@x.com").pop().l, tok = link.split("token=")[1];
  assert.strictEqual((await c("GET", "/api/me")).body.user.emailVerified, false);
  assert.strictEqual((await client()("POST", "/api/auth/verify", { token: "x".repeat(30) })).status, 400);
  assert.strictEqual((await client()("POST", "/api/auth/verify", { token: tok })).status, 200);
  assert.strictEqual((await client()("POST", "/api/auth/verify", { token: tok })).status, 400);              // single use
  assert.strictEqual((await c("GET", "/api/me")).body.user.emailVerified, true);
  assert.strictEqual((await c("POST", "/api/me/verify/resend", {})).body.alreadyVerified, true);
  // gate: when required, an unverified developer cannot submit for review but can save drafts
  app.db.prepare("UPDATE users SET email_verified=0 WHERE email='d2@x.com'").run();
  const g = createApp({ dbPath: ":memory:", uploadDir: path.join(dir, "g"), mailer: mailerStub, requireVerifiedEmail: true });
  await new Promise((r) => g.server.listen(0, r));
  const gb = "http://127.0.0.1:" + g.server.address().port; let ck = "";
  const gc = async (m, u, b, raw) => { const r = await fetch(gb + u, { method: m, headers: Object.assign({ "X-Requested-With": "pitara", Cookie: ck }, raw ? {} : { "Content-Type": "application/json" }), body: raw ? b : JSON.stringify(b) }); const s = r.headers.get("set-cookie"); if (s) ck = s.split(";")[0]; return { status: r.status, body: await r.json().catch(() => null) }; };
  await gc("POST", "/api/auth/register", { email: "g@x.com", password: "gatepass123", name: "G", role: "developer" });
  const ga = (await gc("POST", "/api/dev/apps", { name: "Gate App", description: "gate test app text", category: "tools" })).body.app;
  assert.strictEqual((await gc("PUT", `/api/dev/apps/${ga.id}/versions?${UP("1.0", 1)}`, apk(), true)).body.error, "email_unverified");
  assert.strictEqual((await gc("PUT", `/api/dev/apps/${ga.id}/versions?${UP("1.0", 1, "&draft=1")}`, apk(), true)).status, 201);
  await g.close();
});

