"use strict";
const test = require("node:test");
const assert = require("node:assert");
const os = require("os"), path = require("path"), fs = require("fs"), net = require("net");

process.env.ADMIN_EMAIL = "boss@pitara.test";
process.env.ADMIN_PASSWORD = "BossPassword123";
const { createApp } = require("../server/app");
const { createMailer } = require("../server/mailer");
const tpl = require("../server/mail-templates");
const { makeClient, apk, UP } = require("./_helpers");

let app, base, dir, sent = [], links = [];
const stub = (configured) => ({ configured, describe: () => ({ configured }), send: async (m) => { sent.push(m); return { sent: true }; } });
const client = makeClient(() => base);
const mailsTo = (e, re) => sent.filter((m) => m.to === e && (!re || re.test(m.subject)));
const lastLink = (e) => links.filter((l) => l.e === e).pop().l;
const tokenOf = (l) => l.split("token=")[1];
async function signup(email, name, extra) { const c = client(); const r = await c("POST", "/api/auth/register", Object.assign({ email, password: "password-" + name, name }, extra)); assert.strictEqual(r.status, 201); return { c, id: r.body.user.id }; }

test.before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pitara-acc-"));
  app = createApp({ dbPath: path.join(dir, "t.db"), uploadDir: path.join(dir, "up"), mailer: stub(true), requireVerifiedEmail: false, onVerifyLink: (e, l) => links.push({ e, l }), onResetLink: (e, l) => links.push({ e, l }) });
  await new Promise((r) => app.server.listen(0, r));
  base = "http://127.0.0.1:" + app.server.address().port;
});
test.after(() => app.close());

test("password change: current password required, validated, signs out OTHER devices only, in-app + e-mail alert, audited", async () => {
  const a = await signup("pc@x.com", "pc", { lang: "en" }), b = client();
  assert.strictEqual((await b("POST", "/api/auth/login", { email: "pc@x.com", password: "password-pc" })).status, 200);
  assert.strictEqual((await client()("POST", "/api/me/password", { currentPassword: "x", newPassword: "whatever123" })).status, 401);
  assert.strictEqual((await a.c("POST", "/api/me/password", { currentPassword: "wrong-one", newPassword: "newpassword1" })).body.error, "wrong_password");
  assert.strictEqual((await a.c("POST", "/api/me/password", { currentPassword: "password-pc", newPassword: "short" })).status, 400);
  assert.strictEqual((await a.c("POST", "/api/me/password", { currentPassword: "password-pc", newPassword: "password-pc" })).body.fields.newPassword, "same_as_current");
  const n = sent.length;
  assert.strictEqual((await a.c("POST", "/api/me/password", { currentPassword: "password-pc", newPassword: "newpassword1" })).status, 200);
  assert.strictEqual((await b("GET", "/api/me")).status, 401);                 // other device signed out
  assert.strictEqual((await a.c("GET", "/api/me")).status, 200);               // this one stays
  assert.strictEqual((await client()("POST", "/api/auth/login", { email: "pc@x.com", password: "password-pc" })).status, 401);
  assert.strictEqual((await client()("POST", "/api/auth/login", { email: "pc@x.com", password: "newpassword1" })).status, 200);
  assert.strictEqual((await a.c("GET", "/api/me/notifications")).body.notifications[0].kind, "security.password_changed");
  assert.strictEqual(sent.length, n + 1); assert.match(sent[n].subject, /password was changed/i); assert.strictEqual(sent[n].to, "pc@x.com");
  assert.ok(sent[n].html.includes("<a ") === false);                           // no link in an alert
  const logs = (await (async () => { const ad = client(); await ad("POST", "/api/auth/login", { email: "boss@pitara.test", password: "BossPassword123" }); return ad("GET", "/api/admin/audit?q=password_change"); })()).body.logs;
  assert.ok(logs.some((l) => l.action === "auth.password_change" && l.actorEmail === "pc@x.com"));
});

test("password change is rate-limited (wrong guesses count)", async () => {
  const a = await signup("rl@x.com", "rl");
  for (let i = 0; i < 5; i++) assert.strictEqual((await a.c("POST", "/api/me/password", { currentPassword: "nope-" + i, newPassword: "newpassword1" })).status, 403);
  assert.strictEqual((await a.c("POST", "/api/me/password", { currentPassword: "password-rl", newPassword: "newpassword1" })).status, 429);
});

test("e-mail change: password + link to the NEW address; old address is alerted; token is single-use; taken addresses refused", async () => {
  const a = await signup("old@x.com", "old"); await signup("taken@x.com", "taken");
  assert.strictEqual((await a.c("POST", "/api/me/email", { newEmail: "new@x.com", password: "bad" })).body.error, "wrong_password");
  assert.strictEqual((await a.c("POST", "/api/me/email", { newEmail: "not-an-email", password: "password-old" })).status, 400);
  assert.strictEqual((await a.c("POST", "/api/me/email", { newEmail: "taken@x.com", password: "password-old" })).status, 409);
  assert.strictEqual((await a.c("POST", "/api/me/email", { newEmail: "new@x.com", password: "password-old" })).status, 200);
  assert.strictEqual((await a.c("GET", "/api/me")).body.user.email, "old@x.com");   // nothing changes until confirmed
  const tok = tokenOf(lastLink("new@x.com"));
  assert.ok(mailsTo("new@x.com", /Naya Pitara email/i).length === 1);
  assert.strictEqual((await client()("POST", "/api/auth/confirm-email", { token: tok })).status, 200);
  assert.strictEqual((await client()("POST", "/api/auth/confirm-email", { token: tok })).status, 400);
  const me = (await a.c("GET", "/api/me")).body.user; assert.strictEqual(me.email, "new@x.com"); assert.strictEqual(me.emailVerified, true);
  assert.ok(mailsTo("old@x.com", /email badal gaya/i).length === 1);                  // alert went to the OLD address
  assert.strictEqual((await client()("POST", "/api/auth/login", { email: "old@x.com", password: "password-old" })).status, 401);
  assert.strictEqual((await client()("POST", "/api/auth/login", { email: "new@x.com", password: "password-old" })).status, 200);
});

test("password reset: mail + link, single use, security alert, proves mailbox ownership", async () => {
  const a = await signup("fr@x.com", "fr", { lang: "hi" });
  await client()("POST", "/api/auth/forgot", { email: "fr@x.com" });
  const tok = tokenOf(lastLink("fr@x.com")), reset = mailsTo("fr@x.com", /पासवर्ड रीसेट/);
  assert.strictEqual(reset.length, 1); assert.ok(reset[0].text.includes("/#/login/reset?token="));   // Hindi mail, link opens the reset screen
  assert.strictEqual((await client()("POST", "/api/auth/reset", { token: tok, password: "brandnewpass1" })).status, 200);
  assert.strictEqual((await a.c("GET", "/api/me")).status, 401);
  const c = client(); await c("POST", "/api/auth/login", { email: "fr@x.com", password: "brandnewpass1" });
  const me = (await c("GET", "/api/me")).body.user; assert.strictEqual(me.emailVerified, true);
  assert.strictEqual((await c("GET", "/api/me/notifications")).body.notifications[0].kind, "security.password_changed");
  assert.strictEqual((await client()("POST", "/api/auth/forgot", { email: "nobody@x.com" })).status, 200);   // no account enumeration
});

test("profile name/language update + verification resend rate limit", async () => {
  const a = await signup("pf@x.com", "pf");
  assert.strictEqual((await a.c("PATCH", "/api/me", { name: "Neha", lang: "hi" })).body.user.lang, "hi");
  assert.strictEqual((await a.c("PATCH", "/api/me", { lang: "fr" })).status, 400);
  assert.strictEqual((await a.c("GET", "/api/me")).body.user.name, "Neha");
  for (let i = 0; i < 3; i++) assert.strictEqual((await a.c("POST", "/api/me/verify/resend", {})).status, 200);
  assert.strictEqual((await a.c("POST", "/api/me/verify/resend", {})).status, 429);
  assert.strictEqual((await client()("POST", "/api/me/verify/resend", {})).status, 401);
});

test("verification is enforced by default only when mail can really be sent; /api/config says so", async () => {
  async function boot(mailer, extra) {
    const g = createApp(Object.assign({ dbPath: ":memory:", uploadDir: path.join(dir, "g" + Math.random()), mailer }, extra || {}));
    await new Promise((r) => g.server.listen(0, r)); return g;
  }
  async function trySubmit(g) {
    const gb = "http://127.0.0.1:" + g.server.address().port; let ck = "";
    const call = async (m, u, b, raw) => { const r = await fetch(gb + u, { method: m, headers: Object.assign({ "X-Requested-With": "pitara", Cookie: ck }, raw ? {} : { "Content-Type": "application/json" }), body: raw ? b : b === undefined ? undefined : JSON.stringify(b) }); const s = r.headers.get("set-cookie"); if (s) ck = s.split(";")[0]; return { status: r.status, body: await r.json().catch(() => null) }; };
    await call("POST", "/api/auth/register", { email: "d@x.com", password: "devpassword1", name: "D", role: "developer" });
    const ap = (await call("POST", "/api/dev/apps", { name: "Gate", description: "gate test application", category: "tools" })).body.app;
    return { cfg: (await call("GET", "/api/config")).body, up: await call("PUT", `/api/dev/apps/${ap.id}/versions?${UP("1.0", 1)}`, apk(), true) };
  }
  const on = await boot(stub(true)), off = await boot(stub(false));
  const a = await trySubmit(on), b = await trySubmit(off);
  assert.deepStrictEqual(a.cfg, { emailEnabled: true, requireVerifiedEmail: true });  assert.strictEqual(a.up.body.error, "email_unverified"); assert.strictEqual(a.up.status, 403);
  assert.deepStrictEqual(b.cfg, { emailEnabled: false, requireVerifiedEmail: false }); assert.strictEqual(b.up.status, 201);   // no SMTP -> nobody is locked out
  await on.close(); await off.close();
});

test("mail templates: every kind in all 3 languages, escaped, script-correct", () => {
  for (const kind of tpl.kinds()) for (const lang of tpl.LANGS) {
    const m = tpl.build(kind, lang, { name: "<b>Asha</b>", link: "https://x.test/#/verify?token=abc", app: "Pixel <Pals>", version: "1.2", reason: "because", email: "n@x.com", role: "moderator" });
    assert.ok(m.subject && m.text && m.html, kind + "/" + lang);
    assert.ok(!/\{\w+\}/.test(m.subject + m.text + m.html), "unfilled placeholder in " + kind + "/" + lang);
    assert.ok(!m.html.includes("<b>Asha") && m.html.includes("&lt;b&gt;Asha"), "html escaped");
    assert.strictEqual(/[ऀ-ॿ]/.test(m.text), lang === "hi", "script of " + lang + "/" + kind);
  }
  assert.throws(() => tpl.build("nope", "en", {}));
});

function fakeSmtp() {
  const msgs = [];
  const srv = net.createServer((s) => {
    let buf = "", inData = false, cur = {};
    s.write("220 fake ESMTP\r\n");
    s.on("data", (d) => {
      buf += d.toString("utf8");
      for (;;) {
        if (inData) { const e = buf.indexOf("\r\n.\r\n"); if (e < 0) return; msgs.push(Object.assign({}, cur, { data: buf.slice(0, e) })); buf = buf.slice(e + 5); inData = false; cur = {}; s.write("250 queued\r\n"); continue; }
        const i = buf.indexOf("\r\n"); if (i < 0) return;
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (/^EHLO/.test(line)) s.write("250-fake\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n");
        else if (/^AUTH PLAIN/.test(line)) { cur.auth = Buffer.from(line.slice(11), "base64").toString(); s.write("235 ok\r\n"); }
        else if (/^MAIL FROM/.test(line)) { cur.from = line; s.write("250 ok\r\n"); }
        else if (/^RCPT TO/.test(line)) { cur.to = line; s.write("250 ok\r\n"); }
        else if (line === "DATA") { inData = true; s.write("354 go\r\n"); }
        else if (line === "QUIT") { s.write("221 bye\r\n"); s.end(); }
        else s.write("500 what\r\n");
      }
    });
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r({ srv, msgs, port: srv.address().port })));
}
const b64parts = (data) => [...data.matchAll(/Content-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)(?=\r\n--|$)/g)].map((m) => Buffer.from(m[1].replace(/\r\n/g, ""), "base64").toString("utf8"));

test("SMTP client: not configured -> sends nothing and says so; delivers UTF-8 multipart; refuses plaintext AUTH; blocks header injection", async () => {
  const none = createMailer({ host: "", from: "" });
  assert.strictEqual(none.configured, false); assert.deepStrictEqual(await none.send({ to: "a@b.co", subject: "s", text: "t" }), { sent: false, reason: "smtp_not_configured" });
  const f = await fakeSmtp();
  try {
    const m = createMailer({ host: "127.0.0.1", port: f.port, from: "Pitara <no-reply@pitara.test>" });
    assert.strictEqual(m.describe().configured, true); assert.ok(!JSON.stringify(m.describe()).includes("pass"));
    const m2 = tpl.build("verify", "hi", { name: "आशा", link: "https://x.test/#/verify?token=t" });
    assert.deepStrictEqual(await m.send({ to: "asha@x.com", subject: m2.subject, text: m2.text, html: m2.html }), { sent: true });
    const got = f.msgs[0]; assert.match(got.to, /<asha@x.com>/); assert.match(got.from, /<no-reply@pitara.test>/);
    assert.match(got.data, /Subject: =\?UTF-8\?B\?/); assert.match(got.data, /multipart\/alternative/);
    const parts = b64parts(got.data); assert.ok(parts[0].includes("आशा") && parts[0].includes("#/verify?token=t") && parts[1].includes("<a "));
    assert.deepStrictEqual(await m.send({ to: "bad address", subject: "s", text: "t" }), { sent: false, reason: "bad_recipient" });
    await m.send({ to: "x@y.co", subject: "Hi\r\nBcc: evil@x.com", text: ".leading dot\r\nline" });
    assert.ok(!/^Bcc:/mi.test(f.msgs[1].data.split("\r\n\r\n")[0]));                       // CR/LF stripped from headers
    const withAuth = createMailer({ host: "127.0.0.1", port: f.port, from: "n@x.com", user: "u", pass: "p" });
    assert.strictEqual((await withAuth.send({ to: "x@y.co", subject: "s", text: "t" })).reason, "smtp_refusing_plaintext_auth");   // never send credentials in clear
    const local = createMailer({ host: "127.0.0.1", port: f.port, from: "n@x.com", user: "u", pass: "p", allowInsecure: true });
    assert.deepStrictEqual(await local.send({ to: "x@y.co", subject: "s", text: "t" }), { sent: true }); assert.strictEqual(f.msgs[2].auth, "\0u\0p");
    const dead = createMailer({ host: "127.0.0.1", port: 1, from: "n@x.com", timeoutMs: 500 });
    assert.strictEqual((await dead.send({ to: "x@y.co", subject: "s", text: "t" })).sent, false);   // failure is reported, never thrown
  } finally { f.srv.close(); }
});

test("notifications: history paging, delete, clear-read; preferences switch categories off; security cannot be switched off", async () => {
  const a = await signup("np@x.com", "np");
  const dv = await signup("npdev@x.com", "npdev", { role: "developer" });
  const ad = client(); await ad("POST", "/api/auth/login", { email: "boss@pitara.test", password: "BossPassword123" });
  const ap = (await dv.c("POST", "/api/dev/apps", { name: "Pref App", description: "preference test app", category: "tools" })).body.app;
  const vs = [];
  for (let i = 1; i <= 3; i++) vs.push((await dv.c("PUT", `/api/dev/apps/${ap.id}/versions?${UP("1." + i, i, "&autoPublish=0")}`, apk(), { raw: true })).body.version.id);
  for (const v of vs) assert.strictEqual((await ad("POST", `/api/admin/versions/${v}/review`, { decision: "approve" })).status, 200);
  let r = await dv.c("GET", "/api/me/notifications?limit=2");
  assert.strictEqual(r.body.notifications.length, 2); assert.strictEqual(r.body.hasMore, true); assert.strictEqual(r.body.unread, 3);
  const older = await dv.c("GET", "/api/me/notifications?limit=2&before=" + r.body.notifications[1].id);
  assert.strictEqual(older.body.notifications.length, 1); assert.strictEqual(older.body.hasMore, false);
  assert.strictEqual((await dv.c("POST", "/api/me/notifications/read", { ids: [r.body.notifications[0].id] })).status, 200);
  assert.strictEqual((await dv.c("GET", "/api/me/notifications")).body.unread, 2);
  assert.strictEqual((await dv.c("DELETE", "/api/me/notifications")).body.deleted, 1);                    // clears only READ items
  assert.strictEqual((await dv.c("DELETE", "/api/me/notifications/" + older.body.notifications[0].id)).status, 200);
  assert.strictEqual((await a.c("DELETE", "/api/me/notifications/" + r.body.notifications[1].id)).status, 404);   // not yours
  // preferences
  r = await dv.c("GET", "/api/me/notification-prefs");
  assert.deepStrictEqual(r.body.prefs.map((p) => [p.category, p.inApp, p.email]), [["submissions", true, false], ["wishlist", true, false], ["verification", true, false], ["community", true, false]]);
  assert.deepStrictEqual(r.body.security, { inApp: true, email: true, locked: true }); assert.strictEqual(r.body.emailEnabled, true);
  assert.strictEqual((await dv.c("PUT", "/api/me/notification-prefs", { prefs: { security: { inApp: false } } })).status, 400);
  assert.strictEqual((await dv.c("PUT", "/api/me/notification-prefs", { prefs: { submissions: { inApp: "no" } } })).status, 400);
  assert.strictEqual((await dv.c("PUT", "/api/me/notification-prefs", { prefs: { submissions: { inApp: false } } })).status, 200);
  const before = (await dv.c("GET", "/api/me/notifications")).body.notifications.length;
  const v4 = (await dv.c("PUT", `/api/dev/apps/${ap.id}/versions?${UP("1.4", 4)}`, apk(), { raw: true })).body.version.id;
  await ad("POST", `/api/admin/versions/${v4}/review`, { decision: "approve" });
  assert.strictEqual((await dv.c("GET", "/api/me/notifications")).body.notifications.length, before);     // in-app switched off
  // e-mail opt-in for a category
  await dv.c("PUT", "/api/me/notification-prefs", { prefs: { submissions: { inApp: true, email: true } } });
  const n = sent.length;
  const v5 = (await dv.c("PUT", `/api/dev/apps/${ap.id}/versions?${UP("1.5", 5)}`, apk(), { raw: true })).body.version.id;
  await ad("POST", `/api/admin/versions/${v5}/review`, { decision: "request_changes", reason: "Please fix the icon" });
  assert.strictEqual(sent.length, n + 1); assert.match(sent[n].subject, /Badlav chahiye/); assert.ok(sent[n].text.includes("Please fix the icon"));
  // security alerts ignore preferences
  await dv.c("PUT", "/api/me/notification-prefs", { prefs: { submissions: { inApp: false, email: false }, wishlist: { inApp: false } } });
  const m = sent.length;
  await dv.c("POST", "/api/me/password", { currentPassword: "password-npdev", newPassword: "another-pass-1" });
  assert.strictEqual(sent.length, m + 1); assert.strictEqual((await dv.c("GET", "/api/me/notifications")).body.notifications[0].kind, "security.password_changed");
});
