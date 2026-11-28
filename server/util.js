"use strict";
/* Small shared helpers for the API modules. */
class HttpError extends Error { constructor(status, code) { super(code); this.status = status; this.code = code; } }

const str = (v, min, max) => (typeof v === "string" && v.trim().length >= min && v.trim().length <= max ? v.trim().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "") : undefined);
const bad = (fields) => ({ status: 400, body: { error: "validation", fields } });
const slugify = (n) => n.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "app";
const now = () => new Date().toISOString().slice(0, 19).replace("T", " ");

/* Reads a raw request body with a hard size cap. Oversized bodies are drained (not stored) so the client reliably receives the 413. */
function readBody(req, max) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers["content-length"]);
    if (Number.isFinite(declared) && declared > max) { req.resume(); return reject(new HttpError(413, "too_large")); }
    const chunks = []; let size = 0, over = false;
    req.on("data", (c) => { size += c.length; if (size > max) over = true; else chunks.push(c); });
    req.on("end", () => (over ? reject(new HttpError(413, "too_large")) : resolve(Buffer.concat(chunks))));
    req.on("error", reject);
  });
}
module.exports = { HttpError, str, bad, slugify, now, readBody };
