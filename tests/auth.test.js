"use strict";
const test = require("node:test");
const assert = require("node:assert");
const os = require("os"), path = require("path"), fs = require("fs");

process.env.ADMIN_EMAIL = "boss@pitara.test";
process.env.ADMIN_PASSWORD = "BossPassword123";
const { createApp } = require("../server/app");

let app, base, resetLinks = [];
test.before(async () => {
  const dbPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pitara-")), "t.db");
  app = createApp({ dbPath, onResetLink: (email, link) => resetLinks.push({ email, link }) });
  await new Promise((r) => app.server.listen(0, r));
  base = "http://127.0.0.1:" + app.server.address().port;
});
test.after(() => app.close());

/* tiny client with a cookie jar */
function client() {
  let cookie = "";
  return async function call(method, url, body, extra) {
    const headers = Object.assign({ "X-Requested-With": "pitara" }, extra);
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (cookie) headers.Cookie = cookie;
    const r = await fetch(base + url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    const sc = r.headers.get("set-cookie");
    if (sc) cookie = sc.split(";")[0].endsWith("=") ? "" : sc.split(";")[0];
    return { status: r.status, body: await r.json().catch(() => null), headers: r.headers };
  };
}

test("health + static security headers", async () => {
  const r = await client()("GET", "/api/health");
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.headers.get("x-content-type-options"), "nosniff");
});

test("register validates input", async () => {
  const c = client();
  let r = await c("POST", "/api/auth/register", { email: "bad", password: "short", name: "" });
  assert.strictEqual(r.status, 400);
  assert.deepStrictEqual(Object.keys(r.body.fields).sort(), ["email", "name", "password"]);
});

test("register → me → logout → me; password is never stored in plain text", async () => {
  const c = client();
  let r = await c("POST", "/api/auth/register", { email: "Asha@Example.com", password: "correct horse", name: "Asha" });
  assert.strictEqual(r.status, 201);
  assert.strictEqual(r.body.user.role, "user");
  assert.strictEqual((await c("GET", "/api/auth/me")).body.user.email, "asha@example.com");
  const row = app.db.prepare("SELECT password_hash FROM users WHERE email='asha@example.com'").get();
  assert.ok(row.password_hash.startsWith("scrypt$") && !row.password_hash.includes("correct horse"));
  await c("POST", "/api/auth/logout", {});
  assert.strictEqual((await c("GET", "/api/auth/me")).body.user, null);
});

test("duplicate email rejected; wrong password gives generic 401", async () => {
  const c = client();
  assert.strictEqual((await c("POST", "/api/auth/register", { email: "asha@example.com", password: "another pass1", name: "X" })).status, 409);
  const r = await c("POST", "/api/auth/login", { email: "asha@example.com", password: "wrong password" });
  assert.strictEqual(r.status, 401);
  assert.strictEqual(r.body.error, "invalid_credentials");
  assert.strictEqual((await c("POST", "/api/auth/login", { email: "nobody@example.com", password: "whatever123" })).body.error, "invalid_credentials");
});

test("self-registration cannot create admin/moderator", async () => {
  const c = client();
  const r = await c("POST", "/api/auth/register", { email: "sneaky@example.com", password: "password123", name: "S", role: "admin" });
  assert.strictEqual(r.body.user.role, "user");
  const d = await client()("POST", "/api/auth/register", { email: "dev@example.com", password: "password123", name: "Dev", role: "developer" });
  assert.strictEqual(d.body.user.role, "developer");
});

test("CSRF: mutating API call without custom header is refused", async () => {
  const r = await fetch(base + "/api/auth/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  assert.strictEqual(r.status, 403);
});

test("permissions are enforced on the server", async () => {
  const anon = client();
  assert.strictEqual((await anon("GET", "/api/admin/users")).status, 401);
  const user = client();
  await user("POST", "/api/auth/login", { email: "asha@example.com", password: "correct horse" });
  assert.strictEqual((await user("GET", "/api/admin/users")).status, 403);
  assert.strictEqual((await user("PATCH", "/api/admin/users/1", { role: "admin" })).status, 403);
  assert.strictEqual((await user("GET", "/api/admin/audit")).status, 403);
});

test("admin can list/promote users; moderator can neither list nor change users; audit logged", async () => {
  const admin = client();
  assert.strictEqual((await admin("POST", "/api/auth/login", { email: "boss@pitara.test", password: "BossPassword123" })).status, 200);
  const list = await admin("GET", "/api/admin/users");
  assert.strictEqual(list.status, 200);
  const asha = list.body.users.find((u) => u.email === "asha@example.com");
  const up = await admin("PATCH", "/api/admin/users/" + asha.id, { role: "moderator" });
  assert.strictEqual(up.body.user.role, "moderator");
  assert.strictEqual((await admin("PATCH", "/api/admin/users/" + asha.id, { role: "superuser" })).status, 400);

  const mod = client();
  await mod("POST", "/api/auth/login", { email: "asha@example.com", password: "correct horse" });
  assert.strictEqual((await mod("GET", "/api/admin/users")).status, 403);   // Part 2: moderators have content permissions only, never user management
  assert.strictEqual((await mod("PATCH", "/api/admin/users/" + asha.id, { role: "admin" })).status, 403);

  const logs = (await admin("GET", "/api/admin/audit")).body.logs;
  assert.ok(logs.some((l) => l.action === "admin.user_update"));
});

test("last active admin cannot be demoted or suspended", async () => {
  const admin = client();
  await admin("POST", "/api/auth/login", { email: "boss@pitara.test", password: "BossPassword123" });
  const me = (await admin("GET", "/api/auth/me")).body.user;
  assert.strictEqual((await admin("PATCH", "/api/admin/users/" + me.id, { role: "user" })).status, 409);
  assert.strictEqual((await admin("PATCH", "/api/admin/users/" + me.id, { status: "suspended" })).status, 409);
});

test("suspending a user kills their session and blocks login", async () => {
  const admin = client(), victim = client();
  await admin("POST", "/api/auth/login", { email: "boss@pitara.test", password: "BossPassword123" });
  await victim("POST", "/api/auth/register", { email: "vic@example.com", password: "password123", name: "Vic" });
  const id = (await victim("GET", "/api/auth/me")).body.user.id;
  await admin("PATCH", "/api/admin/users/" + id, { status: "suspended" });
  assert.strictEqual((await victim("GET", "/api/auth/me")).body.user, null);
  assert.strictEqual((await client()("POST", "/api/auth/login", { email: "vic@example.com", password: "password123" })).status, 401);
});

test("password reset: single-use token, old password stops working, sessions revoked", async () => {
  const c = client();
  await c("POST", "/api/auth/login", { email: "asha@example.com", password: "correct horse" });
  const before = resetLinks.length;
  assert.strictEqual((await client()("POST", "/api/auth/forgot", { email: "ghost@example.com" })).status, 200);  // no account leak
  assert.strictEqual(resetLinks.length, before);
  await client()("POST", "/api/auth/forgot", { email: "asha@example.com" });
  const token = new URL(resetLinks.at(-1).link.replace("#/", "")).searchParams.get("token");
  assert.strictEqual((await client()("POST", "/api/auth/reset", { token, password: "brand new pass" })).status, 200);
  assert.strictEqual((await c("GET", "/api/auth/me")).body.user, null);                 // old session revoked
  assert.strictEqual((await client()("POST", "/api/auth/reset", { token, password: "again again1" })).status, 400);  // single use
  assert.strictEqual((await client()("POST", "/api/auth/login", { email: "asha@example.com", password: "correct horse" })).status, 401);
  assert.strictEqual((await client()("POST", "/api/auth/login", { email: "asha@example.com", password: "brand new pass" })).status, 200);
});

test("login is rate limited", async () => {
  const c = client(); let last;
  for (let i = 0; i < 12; i++) last = await c("POST", "/api/auth/login", { email: "rate@example.com", password: "bad password" });
  assert.strictEqual(last.status, 429);
});

test("migrations are recorded and static server blocks path traversal", async () => {
  assert.ok(app.db.prepare("SELECT 1 FROM schema_migrations WHERE name='001_init.sql'").get());
  const r = await fetch(base + "/..%2f..%2fetc/passwd");
  assert.ok([403, 404].includes(r.status));
});
