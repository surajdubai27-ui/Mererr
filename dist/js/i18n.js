/*
 * Pitara i18n engine.
 *  - Hinglish is the default for every new visitor (no browser-language sniffing).
 *  - All user-facing strings live in /locales/*.js (window.LUMIO_LOCALES).
 *  - Add a language: drop a new locale file, add its id to `order` below. Nothing else.
 *  - The core (t, formatters, storage) has no DOM dependency so it can be unit-tested in Node.
 */
(function (root, factory) {
  var api = factory(root);
  root.LUMIO_I18N = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis, function (root) {
  "use strict";

  var STORAGE_KEY = "pitara.lang";
  var LEGACY_STORAGE_KEY = "lumio.lang"; // read once for visitors who chose a language before the rename
  var COOKIE_KEY = "pitara_lang";
  var LEGACY_COOKIE_KEY = "lumio_lang";
  var hasDOM = typeof document !== "undefined" && !!document.documentElement;

  var config = {
    defaultLang: "hinglish",
    fallbackChain: ["hinglish", "en"], // used when a key is missing in the active language
    order: ["hinglish", "en", "hi"],   // order shown in the switcher
    debug: false
  };

  var current = null;
  var listeners = [];
  var warned = {};
  var globalParams = {};

  /* ---------- locale registry ---------- */
  function locales() { return root.LUMIO_LOCALES || {}; }

  function available() {
    var all = locales();
    var out = config.order.filter(function (id) { return all[id]; });
    Object.keys(all).forEach(function (id) { if (out.indexOf(id) === -1) out.push(id); });
    return out;
  }

  function meta(id) {
    var l = locales()[id];
    return (l && l._meta) || null;
  }

  function languages() {
    return available().map(function (id) {
      var m = meta(id) || {};
      return { id: id, name: m.name || id, englishName: m.englishName || id, htmlLang: m.htmlLang || id, dir: m.dir || "ltr" };
    });
  }

  function isValid(id) { return typeof id === "string" && !!locales()[id]; }

  /* ---------- locale URLs: / (Hinglish) · /en/ · /hi/  (only on http/https; file:// keeps ?lang=) ---------- */
  function usesPaths() { return typeof location !== "undefined" && /^https?:$/.test(location.protocol); }
  function segmentFor(id) { var m = meta(id); return (m && m.path) || ""; }
  function stripSegment(pathname) {
    var parts = pathname.split("/"); // "/en/" -> ["", "en", ""]
    var all = languages();
    for (var i = 0; i < all.length; i++) {
      var s = segmentFor(all[i].id);
      if (s && parts[1] === s) { parts.splice(1, 1); break; }
    }
    var rest = parts.join("/");
    return rest.charAt(0) === "/" ? rest : "/" + rest;
  }
  function pathFor(id) {
    var rest = stripSegment(location.pathname), seg = segmentFor(id);
    return seg ? "/" + seg + rest : rest;
  }
  function readPathLang() {
    if (!usesPaths()) return null;
    var seg = location.pathname.split("/")[1];
    var all = languages();
    for (var i = 0; i < all.length; i++) if (segmentFor(all[i].id) && segmentFor(all[i].id) === seg) return all[i].id;
    return null;
  }
  function syncUrl(id) {
    if (!usesPaths() || !root.history || !root.history.replaceState) return;
    try {
      var p = new URLSearchParams(location.search); p.delete("lang");
      var qs = p.toString();
      var next = pathFor(id) + (qs ? "?" + qs : "") + location.hash;
      if (next !== location.pathname + location.search + location.hash) root.history.replaceState(root.history.state, "", next);
    } catch (e) {}
  }

  function lookup(id, key) {
    var node = locales()[id];
    if (!node) return undefined;
    var parts = key.split(".");
    for (var i = 0; i < parts.length; i++) {
      if (node == null || typeof node !== "object") return undefined;
      node = node[parts[i]];
    }
    return node;
  }

  /* ---------- translation ---------- */
  function pluralCategory(id, n) {
    try {
      var m = meta(id);
      return new Intl.PluralRules((m && m.numberLocale) || "en").select(n);
    } catch (e) { return "other"; }
  }

  function resolve(key, params, lang) {
    var chain = [lang].concat(config.fallbackChain);
    var seen = {};
    for (var i = 0; i < chain.length; i++) {
      var id = chain[i];
      if (!id || seen[id] || !locales()[id]) continue;
      seen[id] = true;
      var v;
      if (params && typeof params.count === "number") {
        v = lookup(id, key + "_" + pluralCategory(id, params.count));
        if (v === undefined) v = lookup(id, key + "_other");
      }
      if (v === undefined) v = lookup(id, key);
      if (typeof v === "string") return { text: v, lang: id };
    }
    return null;
  }

  function warnOnce(msg) {
    if (warned[msg]) return;
    warned[msg] = true;
    if (typeof console !== "undefined") console.warn("[Pitara i18n] " + msg);
  }

  function numberLocale(id) {
    var m = meta(id || current);
    return (m && m.numberLocale) || "en-IN";
  }

  function formatNumber(n, opts, lang) {
    try { return new Intl.NumberFormat(numberLocale(lang), opts).format(n); }
    catch (e) { return String(n); }
  }

  function formatDate(d, opts, lang) {
    var date = d instanceof Date ? d : new Date(d);
    try { return new Intl.DateTimeFormat(numberLocale(lang), opts || { day: "numeric", month: "short", year: "numeric" }).format(date); }
    catch (e) { return String(d); }
  }

  // Numbers passed as params are locale-formatted. Pass years/IDs as strings.
  function format(text, params, lang) {
    return text.replace(/\{(\w+)\}/g, function (m, name) {
      var v = params && params[name] !== undefined ? params[name] : globalParams[name];
      if (v === undefined || v === null) return m;
      return typeof v === "number" ? formatNumber(v, undefined, lang) : String(v);
    });
  }

  function t(key, params, lang) {
    lang = lang || current || config.defaultLang;
    var r = resolve(key, params, lang);
    if (!r) {
      warnOnce("Missing key: " + key);
      return config.debug ? "⟦" + key + "⟧" : key;
    }
    if (r.lang !== lang) warnOnce("Key '" + key + "' missing in '" + lang + "', used '" + r.lang + "'");
    var out = format(r.text, params, r.lang);
    return config.debug ? "⟦" + out + "⟧" : out;
  }

  /* ---------- persistence ---------- */
  function readStored() { return readStoredFor(STORAGE_KEY, COOKIE_KEY) || readStoredFor(LEGACY_STORAGE_KEY, LEGACY_COOKIE_KEY); }
  function readStoredFor(sk, ck) {
    try { var v = root.localStorage && root.localStorage.getItem(sk); if (isValid(v)) return v; } catch (e) {}
    if (hasDOM) {
      try {
        var m = document.cookie.match(new RegExp("(?:^|; )" + ck + "=([^;]*)"));
        if (m && isValid(decodeURIComponent(m[1]))) return decodeURIComponent(m[1]);
      } catch (e) {}
    }
    return null;
  }

  function persist(id) {
    try { root.localStorage && root.localStorage.setItem(STORAGE_KEY, id); } catch (e) {}
    if (hasDOM) {
      try { document.cookie = COOKIE_KEY + "=" + encodeURIComponent(id) + "; path=/; max-age=31536000; SameSite=Lax"; } catch (e) {}
    }
  }

  function readQuery() {
    if (!hasDOM || !root.location) return {};
    try {
      var p = new URLSearchParams(root.location.search);
      return { lang: p.get("lang"), debug: p.get("i18n") === "debug" };
    } catch (e) { return {}; }
  }

  /* ---------- DOM (guarded) ---------- */
  function parseParams(el) {
    var raw = el.getAttribute("data-i18n-params");
    if (!raw) return undefined;
    try { return JSON.parse(raw); } catch (e) { return undefined; }
  }

  function apply(scope) {
    if (!hasDOM) return;
    scope = scope || document;
    var nodes = scope.querySelectorAll("[data-i18n]");
    for (var i = 0; i < nodes.length; i++) {
      nodes[i].textContent = t(nodes[i].getAttribute("data-i18n"), parseParams(nodes[i]));
    }
    var attrNodes = scope.querySelectorAll("[data-i18n-attr]");
    for (var j = 0; j < attrNodes.length; j++) {
      var el = attrNodes[j];
      var params = parseParams(el);
      el.getAttribute("data-i18n-attr").split(";").forEach(function (pair) {
        var idx = pair.indexOf(":");
        if (idx < 1) return;
        var attr = pair.slice(0, idx).trim();
        var key = pair.slice(idx + 1).trim();
        if (attr && key) el.setAttribute(attr, t(key, params));
      });
    }
  }

  function setMeta(selector, attr, value) {
    var el = document.querySelector(selector);
    if (el) el.setAttribute(attr, value);
  }

  function applyDocumentMeta() {
    if (!hasDOM) return;
    var m = meta(current) || {};
    var html = document.documentElement;
    html.setAttribute("lang", m.htmlLang || current);
    html.setAttribute("dir", m.dir || "ltr");
    html.setAttribute("data-lang", current);
    document.title = t("meta.title");
    setMeta('meta[name="description"]', "content", t("meta.description"));
    setMeta('meta[property="og:title"]', "content", t("meta.title"));
    setMeta('meta[property="og:description"]', "content", t("meta.description"));
    setMeta('meta[property="og:locale"]', "content", m.ogLocale || "en_IN");

    // hreflang alternates (client-side hint; serve per-locale URLs for real SEO)
    var old = document.querySelectorAll("link[data-i18n-alt]");
    for (var i = 0; i < old.length; i++) old[i].parentNode.removeChild(old[i]);
    var base = root.location ? root.location.origin + root.location.pathname : "";
    var head = document.head;
    function hrefFor(id) { return usesPaths() ? root.location.origin + pathFor(id) : base + "?lang=" + id; }
    var canon = document.querySelector('link[rel="canonical"]');
    if (canon) canon.setAttribute("href", hrefFor(current));
    languages().forEach(function (l) {
      var link = document.createElement("link");
      link.rel = "alternate";
      link.hreflang = l.htmlLang;
      link.href = hrefFor(l.id);
      link.setAttribute("data-i18n-alt", "");
      head.appendChild(link);
    });
    var def = document.createElement("link");
    def.rel = "alternate";
    def.hreflang = "x-default";
    def.href = hrefFor(config.defaultLang);
    def.setAttribute("data-i18n-alt", "");
    head.appendChild(def);
  }

  function announce(text) {
    if (!hasDOM) return;
    var live = document.getElementById("lumio-live");
    if (!live) return;
    live.textContent = "";
    setTimeout(function () { live.textContent = text; }, 40);
  }

  /* ---------- public API ---------- */
  function on(fn) {
    listeners.push(fn);
    return function off() { listeners = listeners.filter(function (f) { return f !== fn; }); };
  }

  function setLanguage(id, opts) {
    opts = opts || {};
    if (!isValid(id)) { warnOnce("Unknown language: " + id); return false; }
    var changed = id !== current;
    current = id;
    if (opts.persist !== false) persist(id);
    if (hasDOM) { applyDocumentMeta(); apply(document); }
    if (hasDOM && opts.syncUrl !== false) syncUrl(id);
    listeners.slice().forEach(function (fn) { try { fn(current, changed); } catch (e) { if (typeof console !== "undefined") console.error(e); } });
    if (changed && opts.announce !== false && hasDOM) {
      announce(t("lang.changed", { name: (meta(id) || {}).name || id }));
    }
    return true;
  }

  function init(opts) {
    if (opts) Object.keys(opts).forEach(function (k) { config[k] = opts[k]; });
    var q = readQuery();
    if (q.debug) config.debug = true;
    if (!isValid(config.defaultLang)) config.defaultLang = available()[0];

    var start, fromPath = readPathLang();
    if (isValid(q.lang)) { start = q.lang; persist(start); }        // explicit choice via ?lang=
    else if (fromPath) { start = fromPath; persist(start); }        // explicit choice via URL (/en/, /hi/)
    else {                                                          // returning visitor, else Hinglish
      var stored = readStored();
      start = stored || config.defaultLang;
      if (stored) persist(stored);                                  // also migrates a value saved under the old key
    }
    setLanguage(start, { persist: false, announce: false });
    return current;
  }

  function setGlobalParams(p) { Object.keys(p).forEach(function (k) { globalParams[k] = p[k]; }); }

  return {
    init: init,
    t: t,
    apply: apply,
    on: on,
    setLanguage: setLanguage,
    getLanguage: function () { return current; },
    getMeta: function (id) { return meta(id || current); },
    languages: languages,
    formatNumber: function (n, o) { return formatNumber(n, o); },
    formatDate: function (d, o) { return formatDate(d, o); },
    setGlobalParams: setGlobalParams,
    config: config
  };
});
