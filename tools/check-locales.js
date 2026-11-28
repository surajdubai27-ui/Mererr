#!/usr/bin/env node
/*
 * LUMIO locale checker. Run: node tools/check-locales.js
 * Errors (exit 1):  key parity across languages · placeholder parity · Devanagari in Hinglish ·
 *                   keys used in HTML/JS but missing · hardcoded text in index.html
 * Warnings:         unused keys · Hindi strings with no Devanagari
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const LANGS = ["hinglish", "en", "hi"];
const errors = [];
const warnings = [];

function loadLocales() {
  const ctx = { console };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const id of LANGS) {
    vm.runInContext(fs.readFileSync(path.join(root, "locales", id === "hi" ? "hi.js" : id + ".js"), "utf8"), ctx, { filename: id });
  }
  return ctx.LUMIO_LOCALES;
}

function flatten(obj, prefix = "", out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    if (k === "_meta") continue;
    const key = prefix ? prefix + "." + k : k;
    if (v && typeof v === "object") flatten(v, key, out);
    else out[key] = String(v);
  }
  return out;
}

const L = loadLocales();
const flat = {};
for (const id of LANGS) {
  if (!L[id]) { errors.push(`Locale '${id}' did not register`); continue; }
  flat[id] = flatten(L[id]);
}

// 1. key parity (reference = union)
const all = new Set(LANGS.flatMap((id) => Object.keys(flat[id] || {})));
for (const id of LANGS) {
  for (const key of all) if (!(key in flat[id])) errors.push(`[${id}] missing key: ${key}`);
}

// 2. placeholder parity
const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join(",");
for (const key of all) {
  const sets = LANGS.map((id) => (flat[id][key] !== undefined ? ph(flat[id][key]) : null)).filter((x) => x !== null);
  if (new Set(sets).size > 1) errors.push(`Placeholder mismatch in '${key}': ${LANGS.map((id) => id + "=" + ph(flat[id][key] || "")).join("  ")}`);
}

// 3. script rules
const DEVA = /[ऀ-ॿ]/;
for (const [key, val] of Object.entries(flat.hinglish || {})) {
  if (DEVA.test(val)) errors.push(`[hinglish] Devanagari found in '${key}' (Hinglish must be Roman script)`);
}
for (const [key, val] of Object.entries(flat.hi || {})) {
  const stripped = val.replace(/\{\w+\}/g, "").replace(/[A-Za-z0-9\s©.,:/–—·“”"'!?()-]/g, "");
  if (!DEVA.test(val) && stripped.length === 0 && /[a-z]{4,}/i.test(val.replace(/\{\w+\}/g, "")) && !/^(LUMIO|APK)/.test(val)) {
    warnings.push(`[hi] '${key}' has no Devanagari: ${val}`);
  }
}

// 4. keys used in code
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const jsFiles = fs.readdirSync(path.join(root, "js")).map((f) => path.join(root, "js", f));
const used = new Set();
const dynamicPrefixes = new Set();

for (const m of html.matchAll(/data-i18n="([^"]+)"/g)) used.add(m[1]);
for (const m of html.matchAll(/data-i18n-attr="([^"]+)"/g)) {
  m[1].split(";").forEach((p) => { const i = p.indexOf(":"); if (i > 0) used.add(p.slice(i + 1).trim()); });
}
for (const f of jsFiles) {
  const src = fs.readFileSync(f, "utf8");
  for (const m of src.matchAll(/["'`]([a-z_0-9]+(?:\.[a-z_0-9]+)+)["'`]/g)) used.add(m[1]);
  for (const m of src.matchAll(/["'`]([a-z_0-9]+\.[a-z_0-9]*)["'`]\s*\+/g)) dynamicPrefixes.add(m[1]);
}
const namespaces = new Set([...all].map((k) => k.split(".")[0]));
const isPluralBase = (k) => all.has(k + "_one") || all.has(k + "_other");

for (const key of used) {
  if (/[_.]$/.test(key)) { dynamicPrefixes.add(key); continue; } // built at runtime, e.g. "dev.status_" + s
  const ns = key.split(".")[0];
  if (!namespaces.has(ns)) continue; // not an i18n key (e.g. a CSS class or filename)
  if (!all.has(key) && !isPluralBase(key)) errors.push(`Key used in code but missing from locales: ${key}`);
}

const usedBases = new Set([...used].map((k) => k.replace(/_(one|other)$/, "")));
for (const key of all) {
  const base = key.replace(/_(one|other)$/, "");
  const dyn = [...dynamicPrefixes].some((p) => key.startsWith(p));
  const tpl = /^(dev\.status_|moderation\.reason_)/.test(key); // built with template strings
  if (!usedBases.has(base) && !usedBases.has(key) && !dyn && !tpl) warnings.push(`Unused key: ${key}`);
}

// 5. hardcoded visible text in index.html (leaf elements without data-i18n)
const body = html.slice(html.indexOf("<body"), html.indexOf("<script"));
const leaf = /<([a-z0-9]+)([^>]*)>([^<>]+)<\/\1>/gi;
let m;
while ((m = leaf.exec(body))) {
  const [, tag, attrs, text] = m;
  const t = text.trim();
  if (!t || !/[A-Za-zऀ-ॿ]/.test(t)) continue;
  if (/data-i18n=|data-no-i18n/.test(attrs)) continue;
  if (["script", "style"].includes(tag.toLowerCase())) continue;
  errors.push(`Hardcoded text in index.html <${tag}>: "${t}"`);
}
// attributes that carry visible/announced text
for (const am of body.matchAll(/\s(placeholder|aria-label|title|alt)="([^"]+)"/g)) {
  if (am[2] === "LUMIO" || am[2] === "Pitara") continue; // brand name
  errors.push(`Hardcoded ${am[1]} in index.html: "${am[2]}" (use data-i18n-attr)`);
}

// report
const counts = LANGS.map((id) => `${id}: ${Object.keys(flat[id] || {}).length}`).join("  ");
console.log(`Keys per language → ${counts}`);
warnings.forEach((w) => console.log("  warn  " + w));
errors.forEach((e) => console.log("  ERROR " + e));
console.log(errors.length ? `\n${errors.length} error(s), ${warnings.length} warning(s)` : `\nOK — 0 errors, ${warnings.length} warning(s)`);
process.exit(errors.length ? 1 : 0);
