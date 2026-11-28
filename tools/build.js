#!/usr/bin/env node
/*
 * LUMIO static build → dist/
 *   dist/index.html       Hinglish (default)   hreflang hi-Latn-IN
 *   dist/en/index.html    English
 *   dist/hi/index.html    Hindi
 *   dist/sitemap.xml, dist/robots.txt
 * Each page is pre-rendered in its language (html lang, title, description, og:*, canonical,
 * hreflang alternates, and all data-i18n text/attributes) so crawlers and no-JS users get real content.
 *
 * Usage: SITE_URL=https://yourdomain.com node tools/build.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const dist = path.join(root, "dist");
const SITE = (process.env.SITE_URL || "https://example.com").replace(/\/+$/, "");
const LANGS = ["hinglish", "en", "hi"]; // order = sitemap order; first is x-default
const DEFAULT = "hinglish";

// ---- load locales ----
const ctx = { console };
ctx.window = ctx;
vm.createContext(ctx);
for (const id of LANGS) vm.runInContext(fs.readFileSync(path.join(root, "locales", (id === "hi" ? "hi" : id) + ".js"), "utf8"), ctx);
const L = ctx.LUMIO_LOCALES;

function flatten(obj, prefix = "", out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    if (k === "_meta") continue;
    const key = prefix ? prefix + "." + k : k;
    if (v && typeof v === "object") flatten(v, key, out); else out[key] = String(v);
  }
  return out;
}
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const urlFor = (id) => SITE + "/" + (L[id]._meta.path ? L[id]._meta.path + "/" : "");

const template = fs.readFileSync(path.join(root, "index.html"), "utf8");
const params = { year: String(new Date().getFullYear()) };

function build(id) {
  const meta = L[id]._meta;
  const flat = flatten(L[id]);
  const t = (key) => {
    if (!(key in flat)) throw new Error(`[${id}] missing key ${key}`);
    return flat[key].replace(/\{(\w+)\}/g, (m, n) => (params[n] !== undefined ? params[n] : m));
  };
  let html = template;

  // <html>
  html = html.replace(/<html[^>]*>/i, `<html lang="${meta.htmlLang}" dir="${meta.dir}" data-lang="${id}">`);

  // head metadata
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${esc(t("meta.title"))}</title>`);
  html = html.replace(/(<meta name="description" content=")[^"]*(")/i, `$1${esc(t("meta.description"))}$2`);
  html = html.replace(/(<meta property="og:title" content=")[^"]*(")/i, `$1${esc(t("meta.title"))}$2`);
  html = html.replace(/(<meta property="og:description" content=")[^"]*(")/i, `$1${esc(t("meta.description"))}$2`);
  html = html.replace(/(<meta property="og:locale" content=")[^"]*(")/i, `$1${meta.ogLocale}$2`);

  const links = [`  <link rel="canonical" href="${urlFor(id)}">`];
  for (const other of LANGS) links.push(`  <link rel="alternate" hreflang="${L[other]._meta.htmlLang}" href="${urlFor(other)}" data-i18n-alt>`);
  links.push(`  <link rel="alternate" hreflang="x-default" href="${urlFor(DEFAULT)}" data-i18n-alt>`);
  links.push(`  <meta property="og:url" content="${urlFor(id)}">`);
  html = html.replace("</head>", links.join("\n") + "\n</head>");

  // asset paths (en/ and hi/ live one level deeper)
  const pre = meta.path ? "../" : "";
  html = html.replace(/(href|src)="(css|js|locales)\//g, `$1="${pre}$2/`);

  // pre-render [data-i18n] leaf elements
  html = html.replace(/(<([a-z0-9]+)\b[^>]*?\sdata-i18n="([^"]+)"[^>]*>)(\s*)(<\/\2>)/gi, (m, open, tag, key, ws, close) => open + esc(t(key)) + close);

  // pre-render [data-i18n-attr="attr:key;attr:key"]
  html = html.replace(/<([a-z0-9]+)\b([^>]*?)\sdata-i18n-attr="([^"]+)"([^>]*)>/gi, (m, tag, before, spec, after) => {
    let extra = "";
    for (const pair of spec.split(";")) {
      const i = pair.indexOf(":");
      if (i < 1) continue;
      extra += ` ${pair.slice(0, i).trim()}="${esc(t(pair.slice(i + 1).trim()))}"`;
    }
    return `<${tag}${before} data-i18n-attr="${spec}"${after}${extra}>`;
  });

  return html;
}

// ---- write dist ----
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });
for (const dir of ["css", "js", "locales"]) fs.cpSync(path.join(root, dir), path.join(dist, dir), { recursive: true });

for (const id of LANGS) {
  const seg = L[id]._meta.path;
  const out = path.join(dist, seg, "index.html");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, build(id));
}

const sitemap =
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n` +
  LANGS.map((id) =>
    `  <url>\n    <loc>${urlFor(id)}</loc>\n` +
    LANGS.map((o) => `    <xhtml:link rel="alternate" hreflang="${L[o]._meta.htmlLang}" href="${urlFor(o)}"/>\n`).join("") +
    `    <xhtml:link rel="alternate" hreflang="x-default" href="${urlFor(DEFAULT)}"/>\n  </url>\n`
  ).join("") + `</urlset>\n`;
fs.writeFileSync(path.join(dist, "sitemap.xml"), sitemap);
fs.writeFileSync(path.join(dist, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);

console.log(`Built ${LANGS.length} locale pages → ${path.relative(process.cwd(), dist) || "dist"}  (SITE_URL=${SITE})`);
