"use strict";
const crypto = require("crypto");

/* Password hashing: scrypt (memory-hard, built into Node). Format: scrypt$N$salt$hash */
const N = 16384;
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(pw, salt, 64, { N });
  return `scrypt$${N}$${salt.toString("hex")}$${h.toString("hex")}`;
}
function verifyPassword(pw, stored) {
  const [alg, n, salt, hash] = String(stored).split("$");
  if (alg !== "scrypt") return false;
  const h = crypto.scryptSync(pw, Buffer.from(salt, "hex"), 64, { N: Number(n) });
  const expected = Buffer.from(hash, "hex");
  return h.length === expected.length && crypto.timingSafeEqual(h, expected);
}
const newToken = () => crypto.randomBytes(32).toString("base64url");
const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

/* Tiny in-memory rate limiter (per key, sliding window). Fine for a single instance. */
function rateLimiter(max, windowMs) {
  const hits = new Map();
  return function (key) {
    const now = Date.now();
    const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
    arr.push(now);
    hits.set(key, arr);
    if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
    return arr.length <= max;
  };
}
module.exports = { hashPassword, verifyPassword, newToken, sha256, rateLimiter };
