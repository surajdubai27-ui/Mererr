#!/usr/bin/env node
/* Unit tests for the i18n core (no DOM). Run: node tools/test-engine.js */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const root = path.join(__dirname, "..");

function fresh(storage) {
  const store = Object.assign({}, storage || {});
  const ctx = {
    console: { warn() {}, error: console.error },
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  ["locales/hinglish.js", "locales/en.js", "locales/hi.js", "js/i18n.js"].forEach((f) =>
    vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), ctx, { filename: f })
  );
  return { I: ctx.LUMIO_I18N, ctx, store };
}

let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log("  ok   " + name); }
  catch (e) { console.log("  FAIL " + name + "\n       " + e.message); process.exitCode = 1; }
}

test("new visitor gets Hinglish by default", () => {
  const { I } = fresh();
  assert.strictEqual(I.init(), "hinglish");
  assert.strictEqual(I.t("nav.login"), "Login");
  assert.strictEqual(I.t("hero.title"), "Apni pasand ke apps discover karo.");
});

test("switching to English and Hindi changes strings", () => {
  const { I } = fresh(); I.init();
  I.setLanguage("en");
  assert.strictEqual(I.t("hero.prompt"), "What would you like to explore today?");
  I.setLanguage("hi");
  assert.ok(/[ऀ-ॿ]/.test(I.t("hero.prompt")));
});

test("selection persists and is restored on next visit", () => {
  const a = fresh(); a.I.init(); a.I.setLanguage("hi");
  assert.strictEqual(a.store["pitara.lang"], "hi");
  const b = fresh(a.store);
  assert.strictEqual(b.I.init(), "hi");
});

test("language saved under the old LUMIO key is still honoured", () => {
  const { I } = fresh({ "lumio.lang": "hi" });
  assert.strictEqual(I.init(), "hi");
});

test("invalid stored value falls back to Hinglish", () => {
  const { I } = fresh({ "pitara.lang": "xx" });
  assert.strictEqual(I.init(), "hinglish");
});

test("unknown language is rejected", () => {
  const { I } = fresh(); I.init();
  assert.strictEqual(I.setLanguage("klingon"), false);
  assert.strictEqual(I.getLanguage(), "hinglish");
});

test("plurals + Indian digit grouping", () => {
  const { I } = fresh(); I.init(); I.setLanguage("en");
  assert.strictEqual(I.t("app.reviews", { count: 1 }), "1 review");
  assert.strictEqual(I.t("app.reviews", { count: 124580 }), "1,24,580 reviews");
});

test("placeholders are interpolated; strings are not number-formatted", () => {
  const { I } = fresh(); I.init();
  I.setGlobalParams({ year: "2026" });
  assert.strictEqual(I.t("footer.copyright"), "© 2026 Pitara. Sab rights reserved.");
  assert.strictEqual(I.t("search.results_for", { query: "chess" }), "“chess” ke results");
});

test("missing key in active language falls back to Hinglish, then key", () => {
  const { I, ctx } = fresh(); I.init(); I.setLanguage("hi");
  delete ctx.LUMIO_LOCALES.hi.lang.label;
  assert.strictEqual(I.t("lang.label"), "Language badlo");
  assert.strictEqual(I.t("does.not.exist"), "does.not.exist");
});

test("language list is ordered Hinglish → English → Hindi", () => {
  const { I } = fresh();
  assert.strictEqual(I.languages().map((l) => l.id).join(","), "hinglish,en,hi");
});

console.log(`\n${pass} passed${process.exitCode ? ", with failures" : ""}`);
