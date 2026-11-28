"use strict";
const test = require("node:test");
const assert = require("node:assert");
const os = require("os"), path = require("path"), fs = require("fs");
process.env.ADMIN_EMAIL = "boss@pitara.test";
process.env.ADMIN_PASSWORD = "BossPassword123";
const { createApp } = require("../server/app");
const { makeClient, apk, UP } = require("./_helpers");

let app, base, dir;
const client = makeClient(() => base);
const sent = [];
const mailerStub = { configured: true, describe: () => ({ configured: true }), send: async (m) => { sent.push(m); return { sent: true }; } };
test.before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pitara-adm-"));
  app = createApp({ dbPath: path.join(dir, "t.db"), uploadDir: path.join(dir, "up"), mailer: mailerStub, requireVerifiedEmail: false, onVerifyLink() {}, onResetLink() {} });
  await new Promise((r) => app.server.listen(0, r));
  base = "http://127.0.0.1:" + app.server.address().port;
});
test.after(() => app.close());

let admin, mod, dev, dev2, u1, u2, ids = {}, slug, appId, vId;
async function signup(email, name, role) {
  const c = client(); const r = await c("POST", "/api/auth/register", { email, password: "password-" + name, name, role });
  assert.strictEqual(r.status, 201); c.id = r.body.user.id; return c;
}

test("setup + published app", async () => {
  admin = client(); assert.strictEqual((await admin("POST", "/api/auth/login", { email: "boss@pitara.test", password: "BossPassword123" })).status, 200);
  admin.id = (await admin("GET", "/api/auth/me")).body.user.id;
  mod = await signup("mod@x.com", "mod"); assert.strictEqual((await admin("PATCH", "/api/admin/users/" + mod.id, { role: "moderator" })).status, 200);
  dev = await signup("dev@x.com", "dev", "developer"); dev2 = await signup("dev2@x.com", "dev2", "developer");
  u1 = await signup("u1@x.com", "u1"); u2 = await signup("u2@x.com", "u2");
  let r = await dev("POST", "/api/dev/apps", { name: "Star Tracker", shortDesc: "Stars", description: "Track every star in the sky tonight.", category: "tools", tags: ["space"], features: ["Night mode"] });
  assert.strictEqual(r.status, 201); appId = r.body.app.id; slug = r.body.app.slug;
  r = await dev("PUT", `/api/dev/apps/${appId}/versions?${UP("1.0.0", 1)}`, apk(), { raw: true });
  assert.strictEqual(r.status, 201); vId = r.body.version.id;
  assert.strictEqual((await admin("POST", `/api/admin/versions/${vId}/claim`, {})).status, 200);
  assert.strictEqual((await admin("POST", `/api/admin/versions/${vId}/review`, { decision: "approve" })).status, 200);
  await dev("POST", `/api/dev/versions/${vId}/publish`, {});   // no-op if auto-published
  assert.strictEqual((await client()("GET", "/api/apps/" + slug)).status, 200);
});

test("permission matrix: moderator 403, admin passes", async () => {
  const modCalls = [["GET", "/api/admin/users"], ["GET", "/api/admin/audit"], ["GET", "/api/admin/categories"], ["POST", "/api/admin/categories", { slug: "zzz", labelEn: "Z" }],
    ["GET", "/api/admin/verifications"], ["POST", `/api/admin/versions/${vId}/publish`, {}], ["POST", `/api/admin/versions/${vId}/unpublish`, { reason: "test reason" }],
    ["PATCH", `/api/admin/apps/${appId}`, { name: "Hacked" }], ["DELETE", `/api/admin/apps/${appId}`, { reason: "test reason" }], ["PATCH", "/api/admin/users/" + u1.id, { role: "admin" }]];
  for (const [m, u, b] of modCalls) assert.strictEqual((await mod(m, u, b)).status, 403, m + " " + u);
  for (const [m, u] of [["GET", "/api/admin/users"], ["GET", "/api/admin/audit"], ["GET", "/api/admin/categories"], ["GET", "/api/admin/verifications"]]) assert.strictEqual((await admin(m, u)).status, 200, u);
  assert.strictEqual((await u1("GET", "/api/admin/users")).status, 403);
  assert.strictEqual((await client()("GET", "/api/admin/users")).status, 401);
});

test("last-admin lock and self-suspend", async () => {
  let r = await admin("PATCH", "/api/admin/users/" + admin.id, { role: "user" });
  assert.strictEqual(r.status, 409); assert.strictEqual(r.body.error, "last_admin");
  r = await admin("PATCH", "/api/admin/users/" + admin.id, { status: "suspended" });
  assert.strictEqual(r.status, 409); assert.strictEqual(r.body.error, "self_suspend");
  const a2 = await signup("a2@x.com", "a2"); assert.strictEqual((await admin("PATCH", "/api/admin/users/" + a2.id, { role: "admin" })).status, 200);
  assert.strictEqual((await admin("PATCH", "/api/admin/users/" + a2.id, { role: "user" })).status, 200);   // two admins -> demotion allowed
});

test("categories: create, use, deactivate, delete rules", async () => {
  let r = await admin("POST", "/api/admin/categories", { slug: "space", labelEn: "Space", labelHi: "अंतरिक्ष", labelHinglish: "Space" });
  assert.strictEqual(r.status, 201);
  assert.ok((await client()("GET", "/api/categories")).body.categories.some((c) => c.slug === "space"));
  assert.strictEqual((await admin("PATCH", `/api/admin/apps/${appId}`, { category: "space" })).status, 200);
  r = await admin("DELETE", "/api/admin/categories/space"); assert.ok(r.status === 409, "delete refused while in use: " + r.status);
  assert.strictEqual((await admin("PATCH", "/api/admin/categories/space", { active: false })).status, 200);
  assert.ok(!(await client()("GET", "/api/categories")).body.categories.some((c) => c.slug === "space"));
  assert.strictEqual((await admin("PATCH", `/api/admin/apps/${appId}`, { category: "tools" })).status, 200);
  assert.strictEqual((await admin("DELETE", "/api/admin/categories/space")).status, 200);
  const builtin = (await client()("GET", "/api/categories")).body.categories[0].slug;
  assert.ok((await admin("DELETE", "/api/admin/categories/" + builtin)).status >= 400);               // built-in or in use -> refused
});

test("developer verification: request, pending_exists, approve, reject needs note, no self-verify", async () => {
  const body = { kind: "individual", legalName: "Dev Two", website: "https://dev2.example", evidence: "Official website shows the proof code in footer" };
  let r = await dev2("POST", "/api/dev/verification", body); assert.strictEqual(r.status, 201); const id = r.body.request.id;
  r = await dev2("POST", "/api/dev/verification", body); assert.strictEqual(r.status, 409); assert.strictEqual(r.body.error, "pending_exists");
  assert.strictEqual((await dev2("POST", `/api/admin/verifications/${id}/decision`, { decision: "approve" })).status, 403);   // cannot self-verify
  assert.strictEqual((await dev2("PATCH", "/api/admin/developers/" + dev2.id, { verified: true })).status, 403);
  assert.strictEqual((await admin("POST", `/api/admin/verifications/${id}/decision`, { decision: "reject" })).status, 400);   // note required
  assert.strictEqual((await admin("POST", `/api/admin/verifications/${id}/decision`, { decision: "reject", note: "Proof code not found" })).status, 200);
  r = await dev2("POST", "/api/dev/verification", body); assert.strictEqual(r.status, 201);
  assert.strictEqual((await admin("POST", `/api/admin/verifications/${r.body.request.id}/decision`, { decision: "approve", note: "ok" })).status, 200);
  assert.strictEqual(app.db.prepare("SELECT verified FROM developer_profiles WHERE user_id=?").get(dev2.id).verified, 1);
  const n = (await dev2("GET", "/api/me/notifications")).body.notifications.map((x) => x.kind);
  assert.ok(n.includes("dev.verification_approved") && n.includes("dev.verification_rejected"), n.join());
});

test("admin metadata edit, takedown, restore, remove", async () => {
  let r = await admin("PATCH", `/api/admin/apps/${appId}`, { name: "Star Tracker Pro", shortDesc: "Better stars" }); assert.strictEqual(r.status, 200);
  assert.strictEqual((await client()("GET", "/api/apps/" + slug)).body.app.name, "Star Tracker Pro");
  r = await admin("PATCH", `/api/admin/apps/${appId}`, { status: "suspended", reason: "Policy check" }); assert.strictEqual(r.status, 200);
  assert.strictEqual((await client()("GET", "/api/apps/" + slug)).status, 404);
  assert.strictEqual((await client()("GET", "/api/download/" + vId)).status, 404);
  assert.strictEqual((await admin("PATCH", `/api/admin/apps/${appId}`, { status: "approved" })).status, 200);
  assert.strictEqual((await client()("GET", "/api/apps/" + slug)).status, 200);
  const x = await dev("POST", "/api/dev/apps", { name: "Temp App", description: "Temporary application for removal.", category: "tools" });
  assert.strictEqual((await admin("DELETE", "/api/admin/apps/" + x.body.app.id, { reason: "Test removal" })).status, 200);
  assert.strictEqual(app.db.prepare("SELECT 1 FROM apps WHERE id=?").get(x.body.app.id), undefined);
});

test("reviews: edit, delete, report rules, moderator removal", async () => {
  let r = await u1("POST", `/api/apps/${slug}/reviews`, { rating: 5, body: "Great app for stargazing" }); assert.strictEqual(r.status, 200);
  r = await u2("POST", `/api/apps/${slug}/reviews`, { rating: 1, body: "Spam spam spam spam" }); assert.strictEqual(r.status, 200);
  const list = (await client()("GET", "/api/apps/" + slug)).body; const revs = list.reviews || list.app.reviews;
  const rv = revs.find((x) => x.body.startsWith("Spam")), own = revs.find((x) => x.body.startsWith("Great"));
  assert.strictEqual((await u1("PATCH", "/api/reviews/" + own.id, { rating: 4, body: "Good app for stargazing" })).status, 200);
  assert.strictEqual((await u2("PATCH", "/api/reviews/" + own.id, { rating: 1, body: "not mine at all" })).status, 404);
  assert.strictEqual((await u2("POST", `/api/reviews/${rv.id}/report`, { reason: "spam" })).status, 403);   // own review
  assert.strictEqual((await u1("POST", `/api/reviews/${rv.id}/report`, { reason: "spam" })).status, 201);
  assert.strictEqual((await u1("POST", `/api/reviews/${rv.id}/report`, { reason: "spam" })).status, 409);   // duplicate
  assert.strictEqual((await mod("POST", `/api/admin/reviews/${rv.id}/remove`, { reason: "Spam content" })).status, 200);
  const after = (await client()("GET", "/api/apps/" + slug)).body; assert.ok(!(after.reviews || after.app.reviews).some((x) => x.id === rv.id));
  assert.ok((await u2("GET", "/api/me/notifications")).body.notifications.some((x) => x.kind === "review.removed"));
  assert.strictEqual((await u2("POST", `/api/apps/${slug}/reviews`, { rating: 5, body: "Trying to re-add review" })).body.error, "review_removed");
  assert.strictEqual((await u1("DELETE", "/api/reviews/" + own.id)).status, 200);
  assert.strictEqual(app.db.prepare("SELECT COUNT(*) c FROM reviews WHERE app_id=? AND status='visible'").get(appId).c, 0);
});

test("profiles/privacy + collections limits", async () => {
  assert.strictEqual((await client()("GET", "/api/profiles/userone")).status, 404);                      // unknown
  assert.strictEqual((await u2("PUT", "/api/me/profile", { handle: "usertwo", displayName: "Two", bio: "secret", isPublic: false })).status, 200);
  assert.strictEqual((await client()("GET", "/api/profiles/usertwo")).status, 404);                      // private looks like unknown
  assert.strictEqual((await u1("PUT", "/api/me/profile", { handle: "userone", displayName: "One", bio: "I like space", isPublic: true, show: { bio: true, reviews: false, collections: false, apps: false, joined: false } })).status, 200);
  let p = (await client()("GET", "/api/profiles/userone")).body.profile;
  assert.strictEqual(p.bio, "I like space"); for (const k of ["reviews", "collections", "apps", "joined"]) assert.ok(!(k in p), k);
  assert.ok(!JSON.stringify(p).includes("u1@x.com") && !JSON.stringify(p).includes("email"));
  await u1("PUT", "/api/me/profile", { handle: "userone", isPublic: true, show: { collections: true } });
  const c = (await u1("POST", "/api/me/collections", { name: "Space", isPublic: true })).body.collection;
  assert.strictEqual((await u1("PUT", `/api/me/collections/${c.id}/items/${slug}`)).status, 200);
  p = (await client()("GET", "/api/profiles/userone")).body.profile; assert.strictEqual(p.collections[0].apps[0].slug, slug);
  assert.strictEqual((await u2("PUT", `/api/me/collections/${c.id}/items/${slug}`)).status, 404);          // someone else's collection
  for (let i = 0; i < 19; i++) assert.strictEqual((await u1("POST", "/api/me/collections", { name: "C" + i })).status, 201);
  const r = await u1("POST", "/api/me/collections", { name: "one too many" }); assert.strictEqual(r.status, 409); assert.strictEqual(r.body.error, "too_many");
  assert.strictEqual((await admin("PATCH", "/api/admin/users/" + u1.id, { status: "suspended" })).status, 200);
  assert.strictEqual((await client()("GET", "/api/profiles/userone")).status, 404);                      // suspended hidden
});
