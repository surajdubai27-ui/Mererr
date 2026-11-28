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
test.before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pitara-p3-"));
  app = createApp({ dbPath: path.join(dir, "t.db"), uploadDir: path.join(dir, "up"), requireVerifiedEmail: false, onVerifyLink() {}, onResetLink() {} });
  await new Promise((r) => app.server.listen(0, r));
  base = "http://127.0.0.1:" + app.server.address().port;
});
test.after(() => app.close());

let admin, mod, d1, d2, u1, u2, A, B;
async function signup(email, name, role) { const c = client(); const r = await c("POST", "/api/auth/register", { email, password: "password-" + name, name, role }); assert.strictEqual(r.status, 201); c.id = r.body.user.id; return c; }
async function publish(dev, name, tags, ver) {
  let r = await dev("POST", "/api/dev/apps", { name, shortDesc: name, description: name + " is a useful application for everyone.", category: "tools", tags, features: ["Fast"] }); assert.strictEqual(r.status, 201);
  const a = r.body.app; r = await dev("PUT", `/api/dev/apps/${a.id}/versions?${UP(ver || "1.0.0", 1)}`, apk(), { raw: true }); assert.strictEqual(r.status, 201);
  assert.strictEqual((await admin("POST", `/api/admin/versions/${r.body.version.id}/claim`, {})).status, 200);
  assert.strictEqual((await admin("POST", `/api/admin/versions/${r.body.version.id}/review`, { decision: "approve" })).status, 200);
  await dev("POST", `/api/dev/versions/${r.body.version.id}/publish`, {});
  return { id: a.id, slug: a.slug, vId: r.body.version.id };
}
async function event(body, headers) {
  const r = await fetch(base + "/api/events", { method: "POST", headers: Object.assign({ "content-type": "application/json", "x-requested-with": "pitara" }, headers || {}), body: JSON.stringify(body) });
  return r.json();
}

test("setup", async () => {
  admin = client(); assert.strictEqual((await admin("POST", "/api/auth/login", { email: "boss@pitara.test", password: "BossPassword123" })).status, 200);
  mod = await signup("mod@x.com", "mod"); await admin("PATCH", "/api/admin/users/" + mod.id, { role: "moderator" });
  d1 = await signup("d1@x.com", "d1", "developer"); d2 = await signup("d2@x.com", "d2", "developer"); u1 = await signup("u1@x.com", "u1"); u2 = await signup("u2@x.com", "u2");
  A = await publish(d1, "Alpha Tool", ["space", "demo"]); B = await publish(d2, "Beta Tool", ["demo"]);
});

test("discovery: sort, tag, platform, SDK, developer search, pagination, combined", async () => {
  const get = async (q) => (await client()("GET", "/api/apps?" + q)).body;
  assert.strictEqual((await get("")).apps.length, 2);
  assert.deepStrictEqual((await get("sort=name")).apps.map((a) => a.name), ["Alpha Tool", "Beta Tool"]);
  assert.strictEqual((await get("tag=space")).apps.length, 1);
  assert.strictEqual((await get("tag=nothing")).apps.length, 0);
  assert.strictEqual((await get("platform=android")).apps.length, 2);
  assert.strictEqual((await get("platform=ios")).apps.length, 0);
  assert.strictEqual((await get("minSdk=10")).apps.length, 0);            // apps need a newer Android than API 10
  assert.strictEqual((await get("minSdk=40")).apps.length, 2);
  assert.strictEqual((await get("dev=d1")).apps.length, 1);
  const p1 = await get("page=1&pageSize=1&sort=name"), p2 = await get("page=2&pageSize=1&sort=name");
  assert.strictEqual(p1.total, 2); assert.strictEqual(p1.apps[0].name, "Alpha Tool"); assert.strictEqual(p2.apps[0].name, "Beta Tool");
  const both = await get("tag=demo&dev=d2&platform=android&minSdk=40&sort=rating&page=1&pageSize=5");
  assert.strictEqual(both.total, 1); assert.strictEqual(both.apps[0].name, "Beta Tool");
  const f = (await client()("GET", "/api/discover/facets")).body; assert.ok(f.tags.some((t) => t.tag === "demo" && t.n === 2)); assert.deepStrictEqual(f.platforms, ["android"]);
});

test("home sections come from the DB; curation is admin-only", async () => {
  let h = (await client()("GET", "/api/home")).body;
  assert.strictEqual(h.recent.length, 2); assert.strictEqual(h.featured.length, 0); assert.strictEqual(h.editorsPicks.length, 0); assert.strictEqual(h.trending.length, 0); assert.strictEqual(h.updates.length, 0);
  assert.strictEqual(h.popularCategories[0].slug, "tools"); assert.strictEqual(h.popularCategories[0].count, 2);
  assert.strictEqual((await mod("PUT", `/api/admin/apps/${A.id}/flags`, { featured: true })).status, 403);
  assert.strictEqual((await d1("PUT", `/api/admin/apps/${A.id}/flags`, { featured: true })).status, 403);
  assert.strictEqual((await admin("PUT", `/api/admin/apps/${A.id}/flags`, { featured: "yes" })).status, 400);
  assert.strictEqual((await admin("PUT", `/api/admin/apps/${A.id}/flags`, { featured: true, editorsPick: true })).status, 200);
  assert.strictEqual((await admin("PUT", `/api/admin/apps/${B.id}/flags`, { editorsPick: true })).status, 200);
  h = (await client()("GET", "/api/home")).body; assert.deepStrictEqual(h.featured.map((a) => a.slug), [A.slug]); assert.strictEqual(h.editorsPicks.length, 2);
  assert.strictEqual((await mod("GET", "/api/admin/curation")).status, 403);
  assert.strictEqual((await admin("GET", "/api/admin/curation")).body.apps.length, 2);
  assert.strictEqual((await admin("PUT", `/api/admin/developers/${d1.id}/featured`, { featured: true })).status, 200);
  assert.strictEqual((await admin("PUT", `/api/admin/developers/${u1.id}/featured`, { featured: true })).status, 404);   // only developers
  h = (await client()("GET", "/api/home")).body; assert.strictEqual(h.developers.length, 1); assert.strictEqual(h.developers[0].appCount, 1);
  assert.ok(!JSON.stringify(h.developers).includes("@"));
  await admin("PUT", `/api/admin/apps/${A.id}/flags`, { featured: false }); assert.strictEqual((await client()("GET", "/api/home")).body.featured.length, 0);
});

test("events: real, aggregated, privacy respected; analytics scoped", async () => {
  assert.deepStrictEqual(await event({ kind: "view", slug: A.slug }), { recorded: true });
  assert.strictEqual((await event({ kind: "view", slug: A.slug })).reason, "duplicate");            // once per visitor per day
  assert.strictEqual((await event({ kind: "view", slug: B.slug }, { DNT: "1" })).recorded, false);  // Do Not Track
  assert.strictEqual((await event({ kind: "view", slug: B.slug }, { "Sec-GPC": "1" })).recorded, false);
  const bad = await fetch(base + "/api/events", { method: "POST", headers: { "content-type": "application/json", "x-requested-with": "pitara" }, body: JSON.stringify({ kind: "click", slug: A.slug }) }); assert.strictEqual(bad.status, 400);
  const nf = await fetch(base + "/api/events", { method: "POST", headers: { "content-type": "application/json", "x-requested-with": "pitara" }, body: JSON.stringify({ kind: "view", slug: "nope" }) }); assert.strictEqual(nf.status, 404);
  assert.deepStrictEqual(Object.keys(app.db.prepare("SELECT * FROM app_events_daily").get()).sort(), ["app_id", "day", "kind", "n"]);   // no user / IP columns
  app.db.prepare("INSERT INTO downloads(version_id,user_id) VALUES (?,?)").run(A.vId, u1.id);
  const a1 = (await d1("GET", "/api/dev/analytics/trends?days=7")).body;
  assert.strictEqual(a1.totals.views, 1); assert.strictEqual(a1.totals.downloads, 1); assert.strictEqual(a1.series.labels.length, 7);
  assert.strictEqual(a1.apps.length, 1); assert.strictEqual(a1.apps[0].slug, A.slug);
  const a2 = (await d2("GET", "/api/dev/analytics/trends")).body; assert.strictEqual(a2.totals.views, 0); assert.strictEqual(a2.totals.downloads, 0);   // other developer sees nothing of A
  assert.strictEqual((await u1("GET", "/api/dev/analytics/trends")).status, 403);
  assert.strictEqual((await d1("GET", "/api/admin/analytics/trends")).status, 403);
  assert.strictEqual((await mod("GET", "/api/admin/analytics/trends")).body.totals.views, 1);
  assert.strictEqual((await client()("GET", "/api/home")).body.trending[0].slug, A.slug);               // trending reflects real activity
});

test("recommendations: rule-based, honest reasons, user control", async () => {
  assert.strictEqual((await u2("GET", "/api/me/recommendations")).body.items.length, 0);               // no signals -> nothing invented
  assert.strictEqual((await client()("GET", "/api/me/recommendations")).status, 401);
  let r = (await u1("GET", "/api/me/recommendations")).body;                                           // u1 downloaded A (tools)
  assert.strictEqual(r.items.length, 1); assert.strictEqual(r.items[0].slug, B.slug); assert.deepStrictEqual(r.items[0].reason, { rule: "category", category: "tools" });
  assert.deepStrictEqual((await client()("GET", "/api/home")).body.recommended, []);
  assert.strictEqual((await u1("GET", "/api/home")).body.recommended.length, 1);
  assert.strictEqual((await u1("POST", "/api/me/recommendations/dismiss", { slug: B.slug })).status, 200);
  assert.strictEqual((await u1("GET", "/api/me/recommendations")).body.items.length, 0);
  assert.strictEqual((await u1("DELETE", "/api/me/recommendations/dismissed")).body.cleared, 1);
  assert.strictEqual((await u1("GET", "/api/me/recommendations")).body.items.length, 1);
  assert.strictEqual((await u1("PUT", "/api/me/recommendations", { enabled: false })).status, 200);
  r = (await u1("GET", "/api/me/recommendations")).body; assert.strictEqual(r.enabled, false); assert.strictEqual(r.items.length, 0);
  assert.strictEqual((await u1("GET", "/api/home")).body.recommended.length, 0);
  assert.strictEqual((await u1("PUT", "/api/me/recommendations", { enabled: "no" })).status, 400);
});

test("studio dashboard: my submissions", async () => {
  assert.strictEqual((await client()("GET", "/api/studio/mine")).status, 401);
  const r = await u1("POST", "/api/studio/videos", { title: "My mod showcase", category: "mods", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }); assert.strictEqual(r.status, 201);
  const m = (await u1("GET", "/api/studio/mine")).body; assert.strictEqual(m.videos.length, 1); assert.strictEqual(m.counts.pending, 1);
  assert.strictEqual((await u2("GET", "/api/studio/mine")).body.videos.length, 0);
});
