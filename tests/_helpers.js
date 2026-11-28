"use strict";
/* Shared test helpers (not a test file): HTTP client with cookie jar, synthetic PNG/JPEG/APK builders. */
const crypto = require("crypto"), zlib = require("zlib");
function makeClient(getBase) {
  return function client() {
    let cookie = "";
    return async (method, url, body, opts) => {
      opts = opts || {};
      const headers = { "X-Requested-With": "pitara" };
      if (body !== undefined && !opts.raw) headers["Content-Type"] = "application/json";
      if (cookie) headers.Cookie = cookie;
      const r = await fetch(getBase() + url, { method, headers, body: opts.raw ? body : body !== undefined ? JSON.stringify(body) : undefined });
      const sc = r.headers.get("set-cookie");
      if (sc) cookie = sc.split(";")[0].endsWith("=") ? "" : sc.split(";")[0];
      const ct = r.headers.get("content-type") || "";
      return { status: r.status, body: ct.includes("json") ? await r.json() : Buffer.from(await r.arrayBuffer()), headers: r.headers };
    };
  };
}
const crc32 = (b) => zlib.crc32(b) >>> 0;
function chunk(type, data) { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([l, td, c]); }
function makePng(w, h) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(Buffer.alloc((w + 1) * h))), chunk("IEND", Buffer.alloc(0))]);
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
module.exports = { makeClient, makePng, makeZip, apk, UP };
