"use strict";
/* Seeds a RUNNING dev server through its real HTTP API (no DB shortcuts) for tests/e2e/admin_e2e.py.
   Usage: BASE=http://127.0.0.1:3055 ADMIN_EMAIL=... ADMIN_PASSWORD=... node tests/e2e/seed.js */
const { makeClient, apk, UP } = require("../_helpers");
const BASE = process.env.BASE, client = makeClient(() => BASE);
const AE = process.env.ADMIN_EMAIL, AP = process.env.ADMIN_PASSWORD;
const ok = (r, s, what) => { if (r.status !== s) throw new Error(what + " -> " + r.status + " " + JSON.stringify(r.body)); return r; };
(async () => {
  const admin = client(); ok(await admin("POST", "/api/auth/login", { email: AE, password: AP }), 200, "admin login");
  const reg = async (email, name, role) => { const c = client(); const r = ok(await c("POST", "/api/auth/register", { email, password: "password-" + name, name, role }), 201, "register " + name); return { c, id: r.body.user.id }; };
  const m = await reg("mod@x.com", "mod"); ok(await admin("PATCH", "/api/admin/users/" + m.id, { role: "moderator" }), 200, "promote mod");
  const d1 = await reg("dev1@x.com", "dev1", "developer"), d2 = await reg("dev2@x.com", "dev2", "developer");
  const u1 = await reg("user1@x.com", "user1"), u2 = await reg("user2@x.com", "user2");
  // an upload without draft=1 is submitted for review immediately
  async function mkApp(dev, name, cat, publish) {
    const a = ok(await dev.c("POST", "/api/dev/apps", { name, shortDesc: name + " short", description: name + " does useful things for everyone.", category: cat, tags: ["demo"], features: ["Fast"] }), 201, "app " + name).body.app;
    const v = ok(await dev.c("PUT", `/api/dev/apps/${a.id}/versions?${UP("1.0.0", 1)}`, apk(), { raw: true }), 201, "version").body.version;
    return { app: a, v };
  }
  const a1 = await mkApp(d1, "Star Tracker", "tools");
  ok(await d1.c("PATCH", "/api/dev/versions/" + a1.v.id, { autoPublish: true }), 200, "autopublish");
  const a2 = await mkApp(d1, "Pending Notes", "productivity");           // stays in the review queue
  const a3 = await mkApp(d2, "Sky Quiz", "education");
  ok(await admin("POST", `/api/admin/versions/${a1.v.id}/claim`, {}), 200, "claim a1");
  ok(await admin("POST", `/api/admin/versions/${a1.v.id}/review`, { decision: "approve" }), 200, "approve a1");
  ok(await admin("POST", `/api/admin/versions/${a3.v.id}/claim`, {}), 200, "claim a3");
  ok(await admin("POST", `/api/admin/versions/${a3.v.id}/review`, { decision: "approve" }), 200, "approve a3");
  const pub = (await d1.c("POST", `/api/dev/versions/${a1.v.id}/publish`, {})).status; 
  await d2.c("POST", `/api/dev/versions/${a3.v.id}/publish`, {});   // no-op when auto-publish already published it
  // reviews + reports + verification + profile
  ok(await u1.c("POST", `/api/apps/${a1.app.slug}/reviews`, { rating: 5, body: "Great app for stargazing" }), 200, "review u1");
  ok(await u2.c("POST", `/api/apps/${a1.app.slug}/reviews`, { rating: 2, body: "Spammy review text here" }), 200, "review u2");
  const rv = (await client()("GET", "/api/apps/" + a1.app.slug)).body; const r2 = (rv.reviews || rv.app && rv.app.reviews || []).find((x) => x.body.startsWith("Spammy"));
  if (r2) ok(await u1.c("POST", `/api/reviews/${r2.id}/report`, { reason: "spam", note: "looks like spam" }), 201, "report review");
  ok(await u1.c("POST", `/api/apps/${a1.app.slug}/report`, { reason: "broken", note: "crashes on start" }), 201, "report app");
  ok(await d2.c("POST", "/api/dev/verification", { kind: "individual", legalName: "Dev Two", website: "https://dev2.example", evidence: "Official website shows the proof code at the footer" }), 201, "verification");
  ok(await u1.c("PUT", "/api/me/profile", { handle: "userone", displayName: "User One", bio: "I like space apps", isPublic: true, show: { bio: true, reviews: true, collections: true, apps: false, joined: false } }), 200, "profile");
  ok(await u2.c("PUT", "/api/me/profile", { handle: "usertwo", displayName: "User Two", isPublic: false }), 200, "private profile");
  const col = ok(await u1.c("POST", "/api/me/collections", { name: "Space picks", description: "Stars and sky", isPublic: true }), 201, "collection").body.collection;
  ok(await u1.c("PUT", `/api/me/collections/${col.id}/items/${a1.app.slug}`), 200, "item");
  console.log(JSON.stringify({ slugs: [a1.app.slug, a2.app.slug, a3.app.slug], pendingVersion: a2.v.id, publishedFirst: pub }));
})().catch((e) => { console.error("SEED FAILED", e.message); process.exit(1); });
