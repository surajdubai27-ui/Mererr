"use strict";
const test = require("node:test");
const assert = require("node:assert");
const os = require("os"), path = require("path"), fs = require("fs");
process.env.ADMIN_EMAIL = "boss@pitara.test";
process.env.ADMIN_PASSWORD = "BossPassword123";
const { createApp } = require("../server/app");
const { makeClient, apk, UP } = require("./_helpers");

let app, base, dir, dev, appId;
const client = makeClient(() => base);
const files = () => { const d = path.join(dir, "up"); try { return fs.readdirSync(d, { recursive: true }).filter((f) => fs.statSync(path.join(d, f)).isFile()).length; } catch (e) { return 0; } };
function scanner(code) { const f = path.join(dir, "scan" + code + ".sh"); fs.writeFileSync(f, "#!/bin/sh\nexit " + code + "\n", { mode: 0o755 }); return f; }
test.before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pitara-h-"));
  app = createApp({ dbPath: path.join(dir, "t.db"), uploadDir: path.join(dir, "up"), requireVerifiedEmail: false, onVerifyLink() {}, onResetLink() {} });
  await new Promise((r) => app.server.listen(0, r));
  base = "http://127.0.0.1:" + app.server.address().port;
  dev = client(); assert.strictEqual((await dev("POST", "/api/auth/register", { email: "d@x.com", password: "password-d", name: "d", role: "developer" })).status, 201);
  const r = await dev("POST", "/api/dev/apps", { name: "Scan App", description: "An app used for the scan hook test.", category: "tools" }); appId = r.body.app.id;
});
test.after(() => { delete process.env.UPLOAD_SCAN_CMD; app.close(); });

test("upload scan hook: clean passes, infected/failing/missing scanner rejected and file removed", async () => {
  const before = files();
  process.env.UPLOAD_SCAN_CMD = scanner(0);
  let r = await dev("PUT", `/api/dev/apps/${appId}/versions?${UP("1.0.0", 1)}`, apk(), { raw: true }); assert.strictEqual(r.status, 201);
  assert.strictEqual(files(), before + 1);
  process.env.UPLOAD_SCAN_CMD = scanner(1);
  r = await dev("PUT", `/api/dev/apps/${appId}/versions?${UP("1.0.1", 2)}`, apk(), { raw: true }); assert.strictEqual(r.status, 422); assert.strictEqual(r.body.error, "scan_failed");
  assert.strictEqual(files(), before + 1);                                   // rejected upload deleted
  process.env.UPLOAD_SCAN_CMD = path.join(dir, "does-not-exist");
  r = await dev("PUT", `/api/dev/apps/${appId}/versions?${UP("1.0.2", 3)}`, apk(), { raw: true }); assert.strictEqual(r.status, 422);   // fail closed
  assert.strictEqual(files(), before + 1);
  delete process.env.UPLOAD_SCAN_CMD;
  r = await dev("PUT", `/api/dev/apps/${appId}/versions?${UP("1.0.3", 4)}`, apk(), { raw: true }); assert.strictEqual(r.status, 201);   // hook is optional
});

test("/api/events is rate limited per IP", async () => {
  let limited = 0;
  for (let i = 0; i < 130; i++) {
    const r = await fetch(base + "/api/events", { method: "POST", headers: { "content-type": "application/json", "x-requested-with": "pitara" }, body: JSON.stringify({ kind: "bad" }) });
    if (r.status === 429) limited++;
  }
  assert.ok(limited >= 5, "got " + limited);
});
