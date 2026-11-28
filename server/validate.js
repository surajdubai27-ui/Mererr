"use strict";
/* Small schema validator: returns {value} or {errors:{field:code}}. Codes map to locale keys on the client. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const rules = {
  email: (v) => (typeof v === "string" && v.length <= 254 && EMAIL_RE.test(v.trim()) ? v.trim().toLowerCase() : undefined),
  password: (v) => (typeof v === "string" && v.length >= 8 && v.length <= 200 ? v : undefined),
  name: (v) => (typeof v === "string" && v.trim().length >= 1 && v.trim().length <= 80 ? v.trim().replace(/[\u0000-\u001f]/g, "") : undefined),
  role: (v) => (["admin", "moderator", "developer", "user"].includes(v) ? v : undefined),
  status: (v) => (["active", "suspended"].includes(v) ? v : undefined),
  token: (v) => (typeof v === "string" && v.length >= 20 && v.length <= 100 ? v : undefined)
};
function validate(body, fields) {
  const out = {}, errors = {};
  const src = body && typeof body === "object" ? body : {};
  for (const f of fields) {
    const v = rules[f](src[f]);
    if (v === undefined) errors[f] = src[f] == null || src[f] === "" ? "required" : "invalid"; else out[f] = v;
  }
  return Object.keys(errors).length ? { errors } : { value: out };
}
module.exports = { validate };
