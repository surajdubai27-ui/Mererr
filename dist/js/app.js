/*
 * Pitara UI — router, discovery, detail pages, auth, developer portal, moderation.
 * All user-facing text comes from I.t(...) / data-i18n. Sample data below is demo content
 * (app names are brand names; descriptions are developer-written and are never auto-translated).
 */
(function () {
  "use strict";
  var I = window.LUMIO_I18N;
  var t = function (k, p) { return I.t(k, p); };
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }
  function icon(id, cls) {
    return '<svg class="icon ' + (cls || "") + '" aria-hidden="true" focusable="false"><use href="#i-' + id + '"/></svg>';
  }
  function load(key, def) {
    try { var v = localStorage.getItem(key) || localStorage.getItem(key.replace(/^pitara\./, "lumio.")); return v ? JSON.parse(v) : def; } catch (e) { return def; }
  }
  function save(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }
  function fakeHash(seed) { // demo-only checksum so the UI has realistic data
    var h = "", x = 7, i;
    for (i = 0; i < 64; i++) { x = (x * 31 + seed.charCodeAt(i % seed.length) + i * 7) % 16; h += x.toString(16); }
    return h;
  }
  function setI18n(el, key, params) {
    el.setAttribute("data-i18n", key);
    if (params) el.setAttribute("data-i18n-params", JSON.stringify(params)); else el.removeAttribute("data-i18n-params");
    el.textContent = t(key, params);
  }
  function clearI18n(el) {
    el.removeAttribute("data-i18n"); el.removeAttribute("data-i18n-params"); el.textContent = "";
  }

  /* ---------------- sample data ---------------- */
  var CATS = ["games", "productivity", "education", "entertainment", "social", "tools", "finance", "health"];
  var CAT_META = {};   // slug -> { builtin, labels } from /api/categories (custom categories carry their own labels)
  function catLabel(slug) {
    var m = CAT_META[slug];
    if (m && !m.builtin && m.labels) return m.labels[I.getLanguage()] || m.labels.en || slug;
    return t("categories." + slug);
  }
  function loadCategories() {
    return api("GET", "/api/categories").then(function (r) {
      if (r.status !== 200 || !Array.isArray(r.data.categories) || !r.data.categories.length) return;
      CATS = r.data.categories.map(function (c) { CAT_META[c.slug] = c; return c.slug; });
    }).catch(function () {});
  }
  var APPS = [
    { id: "pixel-pals", name: "Pixel Pals", cat: "games", rating: 4.6, reviews: 12840, c1: "#ff8a5b", c2: "#ff3d81", dev: "Tiny Orbit Studio", version: "2.4.1", size: "86 MB", updated: "2026-11-18", available: true, isNew: true, descLang: "en", verified: true, devVerified: true, source: "lumio", host: "", verifiedOn: "2026-11-17",
      desc: "Raise tiny pixel pets, decorate their homes and trade rare friends. A cozy game you can play in five minutes or fifty." },
    { id: "quest-kart", name: "Quest Kart", cat: "games", rating: 4.3, reviews: 3120, c1: "#6a5cff", c2: "#22d3ee", dev: "Neon Garage", version: "1.9.0", size: "142 MB", updated: "2026-11-02", available: false, isNew: true, descLang: "en", verified: true, devVerified: true, source: "lumio", host: "", verifiedOn: "2026-11-01",
      desc: "Race through neon tracks, unlock power-ups and challenge friends in live weekend tournaments." },
    { id: "focusflow", name: "FocusFlow", cat: "productivity", rating: 4.8, reviews: 25610, c1: "#34d399", c2: "#0ea5e9", dev: "Calm Labs", version: "5.2.0", size: "24 MB", updated: "2026-11-21", available: true, isNew: false, descLang: "en", verified: true, devVerified: true, source: "lumio", host: "", verifiedOn: "2026-11-20",
      desc: "A calm to-do list with focus timers and weekly reviews. No clutter, just the next thing to do." },
    { id: "raga-radio", name: "Raga Radio", cat: "entertainment", rating: 4.5, reviews: 8790, c1: "#f59e0b", c2: "#ef4444", dev: "Swar Studio", version: "3.0.4", size: "38 MB", updated: "2026-10-29", available: true, isNew: false, descLang: "hi", verified: true, devVerified: true, source: "lumio", host: "", verifiedOn: "2026-10-30",
      desc: "भारतीय शास्त्रीय और फ्यूज़न संगीत के चुने हुए स्टेशन। सफ़र में, घर पर या काम करते हुए सुनिए।" },
    { id: "paisa-planner", name: "Paisa Planner", cat: "finance", rating: 4.4, reviews: 5320, c1: "#22c55e", c2: "#a3e635", dev: "Kharcha Tech", version: "2.1.7", size: "19 MB", updated: "2026-11-10", available: true, isNew: true, descLang: "hinglish", verified: true, devVerified: true, source: "lumio", host: "", verifiedOn: "2026-11-11",
      desc: "Apna monthly budget banao, kharche track karo aur savings goals set karo. Simple aur bilkul private." },
    { id: "padhai-pro", name: "Padhai Pro", cat: "education", rating: 4.7, reviews: 41200, c1: "#8b5cf6", c2: "#ec4899", dev: "Gyaan Works", version: "7.3.2", size: "52 MB", updated: "2026-11-23", available: true, isNew: false, descLang: "hinglish", verified: true, devVerified: true, source: "lumio", host: "", verifiedOn: "2026-11-22",
      desc: "Class 6 se 12 tak ke notes, quizzes aur doubt-solving videos. Padhai ko aasaan banao." },
    { id: "fit-gully", name: "Fit Gully", cat: "health", rating: 4.1, reviews: 910, c1: "#fb7185", c2: "#f97316", dev: "Gully Games Co", version: "0.9.3", size: "31 MB", updated: "2026-11-14", available: true, isNew: false, descLang: "hinglish", verified: false, devVerified: false, source: "developer", host: "fitgully.example", verifiedOn: "",
      desc: "Ghar par hi 10-minute workouts. Koi equipment nahi chahiye." },
    { id: "toolbox-lite", name: "Toolbox Lite", cat: "tools", rating: 3.9, reviews: 410, c1: "#64748b", c2: "#0ea5e9", dev: "Anon Dev 42", version: "1.0.2", size: "9 MB", updated: "2026-11-20", available: true, isNew: true, descLang: "en", verified: false, devVerified: false, source: "developer", host: "toolbox-lite.example", verifiedOn: "",
      desc: "Calculator, unit converter, QR scanner and more in one tiny app." }
  ];
  APPS.forEach(function (a) { a.checksum = fakeHash(a.id + a.version); });
  function appById(id) { for (var i = 0; i < APPS.length; i++) if (APPS[i].id === id) return APPS[i]; return null; }

  /* ---------------- real catalogue (server) — demo apps above are used only when no backend answers ---------------- */
  var live = false;
  function hue(x) { var h = 0, i; for (i = 0; i < x.length; i++) h = (h * 31 + x.charCodeAt(i)) % 360; return h; }
  function fmtSize(b) { return b >= 1048576 ? (b / 1048576).toFixed(b >= 104857600 ? 0 : 1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB"; }
  function mapApp(a) {
    var l = a.latest || {}, h = hue(a.slug);
    return { id: a.slug, name: a.name, cat: a.category, rating: a.rating || 0, reviews: a.ratingCount || 0,
      c1: "hsl(" + h + ",75%,60%)", c2: "hsl(" + ((h + 50) % 360) + ",75%,55%)", dev: a.developer, version: l.version || "",
      size: l.size ? fmtSize(l.size) : "", updated: (l.created_at || a.updatedAt || "").slice(0, 10), available: !!l.id,
      isNew: l.created_at ? (Date.now() - Date.parse(l.created_at.replace(" ", "T") + "Z")) < 14 * 864e5 : false,
      descLang: a.descLang, verified: a.verified, devVerified: a.developerVerified, source: a.verified ? "lumio" : "developer",
      host: "", verifiedOn: "", desc: a.description, checksum: l.sha256 || "", versionId: l.id || null,
      versionCode: l.versionCode || null, minSdk: l.minSdk || null, abis: l.abis ? String(l.abis).split(",") : [] };
  }
  function loadCatalog() {
    return api("GET", "/api/apps").then(function (r) {
      if (r.status === 200 && r.data && Array.isArray(r.data.apps)) { APPS = r.data.apps.map(mapApp); live = true; }
    }).catch(function () {});
  }
  var NOTE_KEYS = { approved: "notifications.item_approved", rejected: "notifications.item_rejected", updated: "notifications.item_updated" };
  var NOTE_EXTRA = "app.changes_requested app.published app.unpublished app.suspended app.restored app.edited app.removed dev.verification_approved dev.verification_rejected dev.verification_revoked review.removed security.password_changed security.email_changed security.role_changed".split(" ");   // notification kinds that have a notifications.k_* text
  function noteKey(kind) {
    if (NOTE_EXTRA.indexOf(kind) > -1) return "notifications.k_" + kind.replace(/\./g, "_");
    return NOTE_KEYS[String(kind).replace(/^app\./, "")] || "notifications.item_welcome";
  }
  function mapNote(n) { return { id: n.id, key: noteKey(n.kind), params: n.data, read: n.read }; }
  function afterAuthChange() {
    updateAuthUI();
    if (window.PITARA_HOOK) window.PITARA_HOOK(state.view, state.arg, state.query);
    if (!session.user) { state.notes = []; renderBell(); return; }
    if (!live) return;
    api("GET", "/api/me/wishlist").then(function (r) {
      if (r.status !== 200) return;
      var server = r.data.slugs, extra = state.wishlist.filter(function (id) { return server.indexOf(id) === -1 && appById(id); });
      extra.forEach(function (id) { api("PUT", "/api/me/wishlist/" + encodeURIComponent(id)); });   // push local hearts up on first login
      state.wishlist = server.concat(extra); save("pitara.wishlist", state.wishlist); updateHearts();
      if (state.view === "wishlist") renderLists();
    }).catch(function () {});
    api("GET", "/api/me/notifications").then(function (r) {
      if (r.status !== 200) return;
      state.notes = r.data.notifications.map(mapNote); state.notesMore = !!r.data.hasMore;
      renderNotes();
    }).catch(function () {});
    api("GET", "/api/me/downloads").then(function (r) {
      if (r.status !== 200) return;
      r.data.downloads.forEach(function (d) { if (state.collection.indexOf(d.slug) === -1) state.collection.push(d.slug); });
      save("pitara.collection", state.collection);
      if (state.view === "collection") renderLists();
    }).catch(function () {});
  }

  /* ---------------- state ---------------- */
  var state = {
    cat: "all", q: "", verifiedOnly: false, expanded: false,
    wishlist: load("pitara.wishlist", []),
    collection: load("pitara.collection", []),
    notes: [], devApps: [], devStats: null, queue: [], reports: [], stats: {}, studioQueue: [],
    view: "home", arg: ""
  };

  /* ---------------- toasts ---------------- */
  function toast(key, params, type) {
    var host = $("#toasts");
    while (host.children.length >= 3) host.removeChild(host.firstChild);
    var el = document.createElement("div");
    el.className = "toast" + (type ? " toast--" + type : "");
    var p = document.createElement("p"); p.textContent = t(key, params);
    var b = document.createElement("button"); b.type = "button"; b.setAttribute("aria-label", t("a11y.close")); b.innerHTML = icon("close", "icon--sm");
    b.addEventListener("click", function () { if (el.parentNode) el.parentNode.removeChild(el); });
    el.appendChild(p); el.appendChild(b); host.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 5500);
  }

  /* ---------------- reusable bits ---------------- */
  function initials(name) { return name.split(/\s+/).slice(0, 2).map(function (w) { return w.charAt(0); }).join("").toUpperCase(); }
  function appIcon(a, xl) {
    return '<span class="app-icon' + (xl ? " app-icon--xl" : "") + '" style="--c1:' + a.c1 + ";--c2:" + a.c2 + '" aria-hidden="true">' + esc(initials(a.name)) + "</span>";
  }
  function trustBadge(a) {
    return a.verified
      ? '<span class="trust trust--ok">' + icon("shield", "icon--sm") + esc(t("trust.verified")) + "</span>"
      : '<span class="trust trust--warn">' + icon("alert", "icon--sm") + esc(t("trust.unverified")) + "</span>";
  }
  function ratingHTML(a) {
    var r = I.formatNumber(a.rating, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return '<span class="rating" title="' + esc(t("app.rating_label", { rating: r })) + '">' + icon("star", "icon--sm icon--fill") + esc(r) + "</span>";
  }
  function heartHTML(a) {
    var on = state.wishlist.indexOf(a.id) > -1;
    var label = t(on ? "app.wishlist_remove_named" : "app.wishlist_add_named", { name: a.name });
    return '<button class="heart" type="button" data-wish="' + a.id + '" aria-pressed="' + on + '" aria-label="' + esc(label) + '">' + icon("heart") + "</button>";
  }
  function cardHTML(a) {
    return '<article class="card">' + appIcon(a) +
      '<div class="card__body"><h3 class="card__name"><a class="card__link" href="#/app/' + a.id + '" aria-label="' + esc(t("app.view_named", { name: a.name })) + '">' + esc(a.name) + "</a></h3>" +
      '<span class="card__cat">' + esc(catLabel(a.cat)) + "</span>" +
      '<span class="card__meta">' + ratingHTML(a) + trustBadge(a) + "<span>" + esc(t("app.free")) + "</span></span></div>" +
      heartHTML(a) + "</article>";
  }
  function fillGrid(el, list) { el.innerHTML = list.map(cardHTML).join(""); }

  /* ---------------- discovery (home) ---------------- */
  function filtered() {
    var q = state.q.trim().toLowerCase();
    return APPS.filter(function (a) {
      if (state.cat === "apps" && a.cat === "games") return false;
      if (state.cat !== "all" && state.cat !== "apps" && a.cat !== state.cat) return false;
      if (state.verifiedOnly && !a.verified) return false;
      if (q) {
        var hay = (a.name + " " + catLabel(a.cat) + " " + a.dev + " " + a.desc).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function renderHome() {
    // chips
    var chips = $("#chips");
    chips.innerHTML = ["all"].concat(CATS).map(function (c) {
      return '<button class="chip" type="button" data-cat="' + c + '" aria-pressed="' + (state.cat === c) + '">' + esc(c === "all" ? t("categories.all") : catLabel(c)) + "</button>";
    }).join("");

    var list = filtered();
    var isFiltering = !!state.q.trim() || state.cat !== "all" || state.verifiedOnly;
    var shown = (!isFiltering && !state.expanded) ? list.slice(0, 4) : list;

    var title = $("#grid-title");
    if (state.q.trim()) setI18n(title, "search.results_for", { query: state.q.trim() });
    else if (state.cat === "all") setI18n(title, "sections.trending");
    else if (state.cat === "apps") setI18n(title, "nav.apps");
    else { clearI18n(title); title.textContent = catLabel(state.cat); }

    var status = $("#results-status");
    if (isFiltering) { status.textContent = t("search.count", { count: list.length }); } else status.textContent = "";

    fillGrid($("#grid"), shown);
    $("#no-results").hidden = list.length > 0;
    $("#more-btn").hidden = !(!isFiltering && !state.expanded && list.length > shown.length);

    $("#new-section").hidden = isFiltering;
    fillGrid($("#grid-new"), APPS.filter(function (a) { return a.isNew; }).slice(0, 4));
  }

  /* ---------------- app detail ---------------- */
  function renderApp(a) {
    var on = state.wishlist.indexOf(a.id) > -1;
    var dm = I.getMeta(a.descLang) || {};
    var showNote = a.descLang !== I.getLanguage();
    var sourceText = a.source === "lumio" ? t("trust.source_lumio") : t("trust.source_developer") + " (" + a.host + ")";
    var identity = a.devVerified ? t("trust.identity_verified") : t("trust.identity_unverified");
    var verifiedOn = a.verifiedOn ? I.formatDate(a.verifiedOn) : t("trust.not_verified_yet");

    var similar = APPS.filter(function (x) { return x.id !== a.id && (x.cat === a.cat || x.verified); }).slice(0, 3);

    $("#app-detail").innerHTML =
      '<div class="detail__head">' + appIcon(a, true) +
        '<div><h1 id="app-title" tabindex="-1">' + esc(a.name) + "</h1>" +
        '<p class="muted">' + esc(t("app.developer")) + ": " + esc(a.dev) + "</p>" +
        '<p class="card__meta">' + esc(catLabel(a.cat)) + ratingHTML(a) +
          "<span>" + esc(t("app.reviews", { count: a.reviews })) + "</span>" + trustBadge(a) + "</p></div></div>" +

      '<div class="detail__actions">' +
        '<button class="btn btn--primary" type="button" data-download="' + a.id + '"' + (a.available ? "" : " disabled") + ">" + icon("download") +
          "<span>" + esc(t(a.minSdk ? "app.download_apk" : "app.download")) + "</span></button>" +
        '<button class="btn btn--ghost" type="button" data-wish="' + a.id + '" aria-pressed="' + on + '">' + icon("heart") +
          "<span>" + esc(t(on ? "app.wishlist_remove" : "app.wishlist_add")) + "</span></button>" +
        '<button class="link" type="button" data-report="' + a.id + '">' + esc(t("trust.report")) + "</button>" +
      "</div>" +
      (a.available ? "" : '<p class="muted">' + esc(t("states.unavailable")) + "</p>") +
      platformNoteHTML(a) + installGuideHTML() +

      '<dl class="info">' +
        "<div><dt>" + esc(t("app.version")) + "</dt><dd>" + esc(a.version) + "</dd></div>" +
        "<div><dt>" + esc(t("app.size")) + "</dt><dd>" + esc(a.size) + "</dd></div>" +
        "<div><dt>" + esc(t("app.updated")) + "</dt><dd>" + esc(I.formatDate(a.updated)) + "</dd></div>" +
        "<div><dt>" + esc(t("app.category")) + "</dt><dd>" + esc(catLabel(a.cat)) + "</dd></div>" +
        (a.versionCode ? "<div><dt>" + esc(t("app.version_code")) + "</dt><dd>" + esc(a.versionCode) + "</dd></div>" : "") +
        (a.minSdk ? "<div><dt>" + esc(t("app.android_req")) + "</dt><dd>" + esc(sdkLabel(a.minSdk)) + "</dd></div>" : "") +
        (a.abis && a.abis.length ? "<div><dt>" + esc(t("app.abis")) + "</dt><dd>" + esc(a.abis.join(", ")) + "</dd></div>" : "") +
      "</dl>" +

      '<section class="trust-panel' + (a.verified ? "" : " trust-panel--warn") + '" aria-labelledby="trust-title">' +
        '<div class="trust-panel__head"><h2 id="trust-title">' + esc(t("trust.title")) + "</h2>" + trustBadge(a) + "</div>" +
        "<p>" + esc(t(a.verified ? "trust.verified_desc" : "trust.unverified_desc")) + "</p>" +
        (a.verified ? "" : '<p class="warning" role="note">' + esc(t("trust.warning")) + "</p>") +
        '<dl class="facts">' +
          "<div><dt>" + esc(t("trust.developer_identity")) + "</dt><dd>" + esc(a.dev) + " — " + esc(identity) + "</dd></div>" +
          "<div><dt>" + esc(t("trust.source")) + "</dt><dd>" + esc(sourceText) + "</dd></div>" +
          "<div><dt>" + esc(t("app.version")) + "</dt><dd>" + esc(a.version) + "</dd></div>" +
          "<div><dt>" + esc(t("trust.last_verified")) + "</dt><dd>" + esc(verifiedOn) + "</dd></div>" +
          "<div><dt>" + esc(t("trust.checksum")) + "</dt><dd><code>" + esc(a.checksum) + "</code></dd></div>" +
        "</dl>" + (live && a.checksum ? '<p class="hint">' + esc(t("app.checksum_note")) + "</p>" : "") + "</section>" +

      '<section class="desc" aria-labelledby="about-title"><h2 id="about-title">' + esc(t("app.about")) + "</h2>" +
        '<p lang="' + esc(dm.htmlLang || "en") + '">' + esc(a.desc) + "</p>" +
        (showNote ? '<p class="note">' + esc(t("app.dev_text_note")) + "</p>" : "") + "</section>" +

      '<h2>' + esc(t("app.similar")) + '</h2><div class="grid" id="grid-similar">' + similar.map(cardHTML).join("") + "</div>" +
      '<section class="desc" id="app-versions"></section><section class="desc" id="app-reviews" aria-live="polite"></section>';
    if (live && a.versionId) loadReviews(a);
  }
  var ANDROID_NAMES = { 21: "5.0", 22: "5.1", 23: "6.0", 24: "7.0", 25: "7.1", 26: "8.0", 27: "8.1", 28: "9", 29: "10", 30: "11", 31: "12", 32: "12L", 33: "13", 34: "14", 35: "15" };
  function sdkLabel(n) { return ANDROID_NAMES[n] ? "Android " + ANDROID_NAMES[n] + "+ (API " + n + ")" : "API " + n + "+"; }
  function platformNoteHTML(a) {
    if (!a.minSdk) return "";
    var ua = navigator.userAgent || "", android = /Android/i.test(ua), chrome = /Chrome\//.test(ua) && !/EdgA|OPR\/|SamsungBrowser|Firefox|UCBrowser/.test(ua);
    var txt = android ? t("app.android_note") + (chrome ? "" : " " + t("app.other_browser_note")) : t("app.desktop_note");
    return '<p class="note" id="platform-note" role="note">' + esc(txt) + "</p>";
  }
  function installGuideHTML() {
    return '<section class="trust-panel" id="install-guide" aria-labelledby="install-title" hidden><h2 id="install-title">' + esc(t("install.title")) + "</h2><ol>" +
      ["install.step1", "install.step2", "install.step3", "install.step4", "install.step5"].map(function (k) { return "<li>" + esc(t(k)) + "</li>"; }).join("") + "</ol><p>" + esc(t("install.retry")) + "</p></section>";
  }
  function startDownload(a, vid) {
    var url = "/api/download/" + vid;
    toast("app.dl_checking", null, "info");
    fetch(url + "?check=1", { credentials: "same-origin" }).then(function (r) {   // real availability check; no tracking
      if (r.status !== 204) { toast("app.dl_unavailable", null, "error"); return; }
      var l = document.createElement("a"); l.href = url; l.rel = "noopener"; l.style.display = "none";
      document.body.appendChild(l); l.click(); l.remove();                         // browser performs the real download (Chrome shows its own progress / resume)
      if (state.collection.indexOf(a.id) === -1) { state.collection.push(a.id); save("pitara.collection", state.collection); }
      toast("app.download_started", { name: a.name });
      var g = $("#install-guide");
      if (g && a.minSdk) { g.hidden = false; var hd = $("h2", g); hd.setAttribute("tabindex", "-1"); g.scrollIntoView({ behavior: "smooth", block: "nearest" }); hd.focus({ preventScroll: true }); }
    }).catch(function () { toast("errors.network", null, "error"); });
  }
  function reviewForm() {
    return '<div class="panel form"><div class="field"><label for="rev-rating">' + esc(t("app.review_rating")) + '</label><select id="rev-rating">' +
      [5, 4, 3, 2, 1].map(function (n) { return '<option value="' + n + '">' + "\u2605".repeat(n) + "</option>"; }).join("") + '</select></div>' +
      '<div class="field"><label for="rev-body">' + esc(t("app.review_body")) + '</label><textarea id="rev-body" rows="3" maxlength="1000"></textarea></div>' +
      '<button class="btn btn--primary" type="button" data-review="1"><span>' + esc(t("app.review_send")) + "</span></button></div>";
  }
  function loadReviews(a) {
    api("GET", "/api/apps/" + encodeURIComponent(a.id)).then(function (r) {
      var box = $("#app-reviews"), vbox = $("#app-versions");
      if (!box || r.status !== 200 || state.arg !== a.id) return;
      var vs = r.data.versions || [];
      if (vbox) vbox.innerHTML = vs.length ? "<h2>" + esc(t("app.history_title")) + '</h2><div class="table-wrap"><table class="table"><thead><tr><th scope="col">' + esc(t("app.col_version")) + '</th><th scope="col">' + esc(t("app.col_date")) + '</th><th scope="col">' + esc(t("app.col_size")) + '</th><th scope="col">' + esc(t("app.col_get")) + "</th></tr></thead><tbody>" +
        vs.map(function (v) {
          return "<tr><td>" + esc(v.version) + (v.versionCode ? " (" + esc(v.versionCode) + ")" : "") + (v.changelog ? '<div class="muted">' + esc(v.changelog) + "</div>" : "") + '<div class="muted"><code title="' + esc(v.sha256) + '">' + esc(v.sha256.slice(0, 16)) + "…</code></div></td><td>" + esc(I.formatDate(v.created_at.slice(0, 10))) + "</td><td>" + esc(fmtSize(v.size)) +
            '</td><td><button class="btn btn--ghost btn--small" type="button" data-dlver="' + v.id + '" aria-label="' + esc(t("app.get_version", { version: v.version })) + '">' + icon("download", "icon--sm") + "</button></td></tr>";
        }).join("") + "</tbody></table></div>" : "";
      var revs = r.data.reviews || [], me = session.user ? session.user.id : null;
      box.innerHTML = "<h2>" + esc(t("app.review_title")) + "</h2>" +
        (revs.length ? revs.map(function (v) {
          var own = me && v.uid === me, edited = v.updated_at && v.updated_at !== v.created_at;
          var who = v.handle ? '<a class="link" href="#/u/' + encodeURIComponent(v.handle) + '">' + esc(v.name) + "</a>" : esc(v.name);
          var acts = own ? '<button class="link" type="button" data-rev-edit="' + v.id + '">' + esc(t("rv.edit")) + '</button> <button class="link" type="button" data-rev-del="' + v.id + '">' + esc(t("rv.delete")) + "</button>"
            : (me ? '<button class="link" type="button" data-rev-report="' + v.id + '">' + esc(t("rv.report")) + "</button>" : "");
          return '<div class="rev" data-rev="' + v.id + '" data-rating="' + v.rating + '"><div class="rev__meta">' + who + " \u00b7 " + "\u2605".repeat(v.rating) + " \u00b7 " + esc(I.formatDate(v.created_at.slice(0, 10))) + (edited ? " \u00b7 <em>" + esc(t("rv.edited")) + "</em>" : "") + "</div>" +
            (v.body ? '<p class="rev__body">' + esc(v.body) + "</p>" : "") + (acts ? '<div class="row-actions">' + acts + "</div>" : "") + "</div>";
        }).join("") : '<p class="muted">' + esc(t("app.review_none")) + "</p>") +
        (session.user ? reviewForm() : '<p><a href="#/login">' + esc(t("app.review_login")) + "</a></p>");
    }).catch(function () {});
  }

  /* ---------------- wishlist / collection ---------------- */
  function renderLists() {
    var w = state.wishlist.map(appById).filter(Boolean);
    fillGrid($("#grid-wishlist"), w);
    $("#empty-wishlist").hidden = w.length > 0;
    var c = state.collection.map(appById).filter(Boolean);
    fillGrid($("#grid-collection"), c);
    $("#empty-collection").hidden = c.length > 0;
  }

  function updateHearts() {
    $$("[data-wish]").forEach(function (el) {
      var a = appById(el.getAttribute("data-wish"));
      if (!a) return;
      var on = state.wishlist.indexOf(a.id) > -1;
      el.setAttribute("aria-pressed", String(on));
      if (el.classList.contains("heart")) {
        el.setAttribute("aria-label", t(on ? "app.wishlist_remove_named" : "app.wishlist_add_named", { name: a.name }));
      } else {
        $("span", el).textContent = t(on ? "app.wishlist_remove" : "app.wishlist_add");
      }
    });
  }

  function toggleWish(id) {
    var i = state.wishlist.indexOf(id);
    if (i > -1) { state.wishlist.splice(i, 1); toast("app.wishlist_removed"); }
    else { state.wishlist.push(id); toast("app.wishlist_added"); }
    save("pitara.wishlist", state.wishlist);
    if (session.user && live) api(i > -1 ? "DELETE" : "PUT", "/api/me/wishlist/" + encodeURIComponent(id)).catch(function () { toast("errors.network", null, "error"); });
    updateHearts();
    if (i === -1) popHearts(id);
    if (state.view === "wishlist") renderLists();
  }

  /* ---------------- notifications / bell ---------------- */
  function unreadCount() { return state.notes.filter(function (n) { return !n.read; }).length; }
  function renderBell() {
    var n = unreadCount();
    var badge = $("#bell-count"), bell = $("#bell");
    badge.hidden = n === 0;
    badge.textContent = n > 9 ? "9+" : String(n);
    bell.setAttribute("aria-label", n ? t("nav.unread", { count: n }) : t("nav.notifications"));
    bell.setAttribute("title", t("nav.notifications"));
  }
  function renderNotes() {
    $("#notes").innerHTML = state.notes.map(function (n) {
      return '<li class="' + (n.read ? "is-read" : "") + '"><p>' + esc(t(n.key, n.params || undefined)) + "</p></li>";
    }).join("");
    $("#notes-empty").hidden = state.notes.length > 0;
    $("#notes-more").hidden = !state.notesMore;
    $("#mark-read").hidden = unreadCount() === 0;
    renderBell();
  }

  /* ---------------- developer portal ---------------- */
  var DEV_STATUS = { approved: "live", pending: "review", draft: "draft", rejected: "rejected", suspended: "rejected" };
  function loadDev() {
    renderDev();
    var u = session.user;
    if (!u || (u.role !== "developer" && u.role !== "admin")) return;
    Promise.all([api("GET", "/api/dev/apps"), api("GET", "/api/dev/analytics")]).then(function (rs) {
      if (rs[0].status !== 200 || rs[1].status !== 200) { toast("dev.load_error", null, "error"); return; }
      state.devApps = rs[0].data.apps;
      var tot = { apps: state.devApps.length, downloads: 0, wishlisted: 0 };
      rs[1].data.apps.forEach(function (a) { tot.downloads += a.downloads; tot.wishlisted += a.wishlisted; });
      state.devStats = tot; renderDev();
    }).catch(function () { toast("errors.network", null, "error"); });
  }
  function renderDev() {
    var gate = $("#dev-gate"), main = $("#dev-main"), u = session.user;
    var key = !u ? "dev.login_needed" : (u.role !== "developer" && u.role !== "admin") ? "dev.not_developer" : null;
    if (key) { gate.hidden = false; setI18n(gate, key); main.hidden = true; return; }
    gate.hidden = true; main.hidden = false;
    var an = state.devStats || { apps: 0, downloads: 0, wishlisted: 0 };
    $("#dev-stats").innerHTML = stat(t("dev.stat_apps"), I.formatNumber(an.apps)) + stat(t("dev.stat_downloads"), I.formatNumber(an.downloads)) + stat(t("dev.stat_wishlisted"), I.formatNumber(an.wishlisted));
    $("#dev-apps-body").innerHTML = state.devApps.map(function (a) {
      var st = DEV_STATUS[a.status] || "draft";
      return '<tr><td><a class="link" href="#/developer/app/' + a.id + '">' + esc(a.name) + '</a></td><td><span class="status status--' + st + '">' + esc(t("dev.status_" + st)) + "</span></td>" +
        '<td><a class="btn btn--ghost btn--small" href="#/developer/app/' + a.id + '" aria-label="' + esc(t("ded.edit") + " — " + a.name) + '">' + esc(t("ded.edit")) + "</a></td></tr>";
    }).join("");
    var ex = $("#dev-existing"), keepE = ex.value;
    ex.innerHTML = '<option value="">' + esc(t("dev.new_app_option")) + "</option>" + state.devApps.map(function (a) { return '<option value="' + a.id + '">' + esc(a.name) + "</option>"; }).join("");
    ex.value = keepE; if (!ex.value) ex.value = "";

    var langSel = $("#dev-lang"), keep = langSel.value || I.getLanguage();
    langSel.innerHTML = I.languages().map(function (l) { return '<option value="' + l.id + '">' + esc(l.name) + "</option>"; }).join("") +
      '<option value="other">' + esc(t("dev.lang_other")) + "</option>";
    langSel.value = keep;
    var catSel = $("#dev-category"), keepC = catSel.value || CATS[0];
    catSel.innerHTML = CATS.map(function (c) { return '<option value="' + c + '">' + esc(catLabel(c)) + "</option>"; }).join("");
    catSel.value = keepC;
    syncDescLang(); updateCounter(); updateBuildName();
  }
  function stat(label, value) {
    return '<div class="stat"><div class="stat__label">' + esc(label) + '</div><div class="stat__value">' + esc(value) + "</div></div>";
  }
  function syncDescLang() {
    var v = $("#dev-lang").value, m = I.getMeta(v);
    var ta = $("#dev-full");
    if (m) ta.setAttribute("lang", m.htmlLang); else ta.removeAttribute("lang");
  }
  function updateCounter() { $("#dev-short-count").textContent = t("dev.chars", { count: $("#dev-short").value.length, max: 80 }); }
  function updateBuildName() {
    var f = $("#dev-build").files && $("#dev-build").files[0];
    $("#build-name").textContent = f ? f.name : t("dev.no_file");
  }

  /* ---------------- settings ---------------- */
  function renderSettings() {
    var cur = I.getLanguage();
    $("#settings-langs").innerHTML = I.languages().map(function (l) {
      return '<label class="radio"><input type="radio" name="ui-lang" value="' + l.id + '"' + (l.id === cur ? " checked" : "") + '><span lang="' + esc(l.htmlLang) + '">' + esc(l.name) + "</span></label>";
    }).join("");
    $("#settings-name").value = $("#settings-name").value || (session.user && session.user.name) || load("pitara.name", "");
  }

  /* ---------------- forms ---------------- */
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  function errEl(input) { return document.getElementById(input.id + "-error"); }
  function setError(input, key, params) {
    var e = errEl(input);
    input.setAttribute("aria-invalid", "true");
    if (e) { e.hidden = false; setI18n(e, key, params); }
  }
  function clearError(input) {
    var e = errEl(input);
    input.removeAttribute("aria-invalid");
    if (e) { e.hidden = true; clearI18n(e); }
  }
  function firstInvalid(form) { return form.querySelector('[aria-invalid="true"]'); }
  function busy(btn, key) {
    var span = $("span", btn), orig = span.getAttribute("data-i18n");
    setI18n(span, key); btn.disabled = true;
    return function () { setI18n(span, orig); btn.disabled = false; };
  }
  /* ---------------- real backend API (falls back gracefully if no server, e.g. static preview) ---------------- */
  var session = { user: null };
  function api(method, url, body) {
    var opts = { method: method, credentials: "same-origin", headers: { "X-Requested-With": "pitara" } };
    if (body !== undefined) { opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
    return fetch(url, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) { return { status: r.status, data: data }; });
    });
  }
  function updateAuthUI() {
    var u = session.user;
    $$("[data-guest]").forEach(function (el) { el.hidden = !!u; });
    var nu = $("#nav-user"), lb = $("#logout-btn");
    if (nu) { nu.hidden = !u; nu.textContent = u ? u.name : ""; }
    if (lb) lb.hidden = !u;
  }
  function loadSession() {
    return api("GET", "/api/auth/me").then(function (r) { session.user = r.status === 200 ? r.data.user : null; updateAuthUI(); })
      .catch(function () { session.user = null; updateAuthUI(); });
  }
  // Maps a failed API response onto form fields / a toast. Returns nothing.
  function showApiError(r, map) {
    var d = r.data || {};
    if (d.error === "validation" && d.fields) {
      var shown = false;
      Object.keys(d.fields).forEach(function (f) {
        var input = map[f], code = d.fields[f];
        if (!input) return;
        shown = true;
        if (code === "taken") setError(input, "auth.email_taken");
        else if (code === "required") setError(input, "validation.required");
        else if (f === "email") setError(input, "validation.email");
        else if (f === "password") setError(input, "validation.password_short");
        else setError(input, "validation.required");
      });
      if (shown) { var bad = Object.keys(map).map(function (k) { return map[k]; }).filter(function (i) { return i.getAttribute("aria-invalid") === "true"; })[0]; if (bad) bad.focus(); return; }
    }
    if (d.error === "invalid_credentials") toast("auth.invalid_credentials", null, "error");
    else if (d.error === "rate_limited" || r.status === 429) toast("auth.rate_limited", null, "error");
    else toast("auth.server_error", null, "error");
  }
  function submitAuth(btn, path, payload, map, done) {
    var restore = busy(btn, "states.please_wait");
    api("POST", path, payload).then(function (r) {
      restore();
      if (r.status === 200 || r.status === 201) { session.user = r.data.user; afterAuthChange(); done(); }
      else showApiError(r, map);
    }).catch(function () { restore(); toast("errors.network", null, "error"); });
  }

  function fakeRequest(btn, busyKey, done) {
    var restore = busy(btn, busyKey);
    setTimeout(function () { restore(); done(); }, 800);
  }

  function bindAuth() {
    var lf = $("#login-form"), sf = $("#signup-form");
    $$("input", lf).concat($$("input", sf)).forEach(function (i) { i.addEventListener("input", function () { clearError(i); }); });

    lf.addEventListener("submit", function (e) {
      e.preventDefault();
      var em = $("#login-email"), pw = $("#login-password");
      [em, pw].forEach(clearError);
      if (!em.value.trim()) setError(em, "validation.required"); else if (!EMAIL_RE.test(em.value.trim())) setError(em, "validation.email");
      if (!pw.value) setError(pw, "validation.required");
      var bad = firstInvalid(lf);
      if (bad) { bad.focus(); return; }
      submitAuth($("button[type=submit]", lf), "/api/auth/login", { email: em.value.trim(), password: pw.value }, { email: em, password: pw },
        function () { toast("auth.welcome_back"); lf.reset(); location.hash = "#/home"; });
    });

    sf.addEventListener("submit", function (e) {
      e.preventDefault();
      var em = $("#signup-email"), pw = $("#signup-password"), cf = $("#signup-confirm");
      [em, pw, cf].forEach(clearError);
      if (!em.value.trim()) setError(em, "validation.required"); else if (!EMAIL_RE.test(em.value.trim())) setError(em, "validation.email");
      if (!pw.value) setError(pw, "validation.required"); else if (pw.value.length < 8) setError(pw, "validation.password_short");
      if (!cf.value) setError(cf, "validation.required"); else if (cf.value !== pw.value) setError(cf, "validation.password_mismatch");
      var bad = firstInvalid(sf);
      if (bad) { bad.focus(); return; }
      submitAuth($("button[type=submit]", sf), "/api/auth/register", { email: em.value.trim(), password: pw.value, name: em.value.trim().split("@")[0], role: $("#signup-dev").checked ? "developer" : "user" }, { email: em, password: pw },
        function () { toast("auth.account_created"); sf.reset(); location.hash = "#/home"; });
    });

    $$("[data-toggle-password]").forEach(function (b) {
      b.addEventListener("click", function () {
        var input = document.getElementById(b.getAttribute("data-toggle-password"));
        var show = input.type === "password";
        input.type = show ? "text" : "password";
        b.setAttribute("aria-pressed", String(show));
        setI18n(b, show ? "auth.hide_password" : "auth.show_password");
      });
    });
  }

  function bindDev() {
    var form = $("#dev-form");
    $("#dev-short").addEventListener("input", updateCounter);
    $("#dev-lang").addEventListener("change", syncDescLang);
    $("#dev-build").addEventListener("change", updateBuildName);
    $$("input[type=text], textarea", form).forEach(function (i) { i.addEventListener("input", function () { clearError(i); }); });

    form.addEventListener("submit", function (e) { e.preventDefault(); quickSubmit(false); });
    $("#dev-draft").addEventListener("click", function () { quickSubmit(true); });

    function splitList(v, sep) { return v.split(sep).map(function (x) { return x.trim(); }).filter(Boolean); }
    function quickSubmit(draft) {
      var name = $("#dev-name"), short = $("#dev-short"), full = $("#dev-full"), ver = $("#dev-version"), ex = $("#dev-existing"), be = $("#dev-build-error");
      var tagsEl = $("#dev-tags"), featEl = $("#dev-features"), unv = $("#dev-unverified");
      var file = $("#dev-build").files && $("#dev-build").files[0], isNew = !ex.value;
      var vc = $("#dev-vcode"), sdk = $("#dev-sdk"), abe = $("#dev-abi-error");
      var abiSel = $$("input[name=abi]:checked").map(function (c) { return c.value; }), isApk = !!file && /\.apk$/i.test(file.name);
      var tags = splitList(tagsEl.value, ","), feats = splitList(featEl.value, "\n");
      [name, short, full, ver, vc, sdk, tagsEl, featEl].forEach(clearError); be.hidden = true; abe.hidden = true; unv.hidden = true;
      if (isNew) {
        if (!name.value.trim()) setError(name, "validation.required");
        if (!short.value.trim()) setError(short, "validation.required"); else if (short.value.length > 80) setError(short, "validation.max_length", { max: 80 });
        if (full.value.trim().length < 10) setError(full, "validation.required");
      }
      if (tags.length > 10 || tags.some(function (x) { return !/^[\p{L}\p{N}][\p{L}\p{N} -]{0,23}$/u.test(x); })) setError(tagsEl, "ded.err_tags");
      if (feats.length > 10 || feats.some(function (x) { return x.length < 2 || x.length > 80; })) setError(featEl, "ded.err_features");
      var needFile = !draft || !!file;     // a draft without a file just saves the app details
      if (needFile && !/^[0-9A-Za-z][0-9A-Za-z.+-]{0,31}$/.test(ver.value.trim()) && (file || !draft)) setError(ver, "dev.err_version");
      if (!file && !draft) { be.hidden = false; setI18n(be, "dev.err_file"); }
      if (isApk) {
        var vn = Number(vc.value), sn = Number(sdk.value);
        if (!Number.isInteger(vn) || vn < 1) setError(vc, "dev.err_vcode");
        if (!Number.isInteger(sn) || sn < 1 || sn > 40) setError(sdk, "dev.err_vcode");
        if (!abiSel.length) { abe.hidden = false; setI18n(abe, "dev.err_abi"); }
      }
      var bad = firstInvalid(form);
      if (bad) { bad.focus(); return; }
      if (isApk && !abiSel.length) { $("input[name=abi]").focus(); return; }
      if (!file && !draft) { $("#dev-build").focus(); return; }
      if (!file && draft && !isNew) { toast("ded.err_nothing_to_save", null, "error"); return; }
      var btn = draft ? $("#dev-draft") : $("#dev-submit"), restore = busy(btn, "dev.uploading");
      var lang = $("#dev-lang").value;
      var meta = { name: name.value.trim(), shortDesc: short.value.trim(), category: $("#dev-category").value, description: full.value.trim().slice(0, 4000), descLang: ["en", "hi", "hinglish"].indexOf(lang) > -1 ? lang : "en", tags: tags, features: feats };
      var step = isNew ? api("POST", "/api/dev/apps", meta) : Promise.resolve({ status: 201, data: { app: { id: Number(ex.value) } } });
      step.then(function (r) {
        if (r.status !== 201) {
          restore();
          if (r.status === 403 && r.data && r.data.error === "email_unverified") unv.hidden = false;
          else showApiError(r, { name: name, shortDesc: short, description: full, tags: tagsEl, features: featEl });
          return null;
        }
        if (!file) return { status: 201, data: {}, appId: r.data.app.id, noFile: true };
        var qs = "?version=" + encodeURIComponent(ver.value.trim()) + "&file=" + encodeURIComponent(file.name) + "&changelog=" + encodeURIComponent($("#dev-notes").value.trim().slice(0, 1000)) + (draft ? "&draft=1" : "");
        if (isApk) qs += "&versionCode=" + encodeURIComponent(vc.value) + "&minSdk=" + encodeURIComponent(sdk.value) + "&abis=" + encodeURIComponent(abiSel.join(","));
        return fetch("/api/dev/apps/" + r.data.app.id + "/versions" + qs, { method: "PUT", credentials: "same-origin", headers: { "X-Requested-With": "pitara", "Content-Type": "application/octet-stream" }, body: file })
          .then(function (u) { return u.json().catch(function () { return {}; }).then(function (d) { return { status: u.status, data: d, appId: r.data.app.id }; }); });
      }).then(function (u) {
        if (!u) return;
        restore();
        var f = (u.data && u.data.fields) || {};
        if (u.status === 201) {
          toast(draft ? "ded.draft_saved" : "dev.submitted"); form.reset(); updateBuildName(); updateCounter(); syncDescLang(); loadDev();
          if (draft && isNew) location.hash = "#/developer/app/" + u.appId;   // continue in the full editor
        }
        else if (u.status === 403 && u.data && u.data.error === "email_unverified") unv.hidden = false;
        else if (u.status === 413) toast("dev.err_size", null, "error");
        else if (u.status === 409) { if (f.versionCode) { setError(vc, "dev.code_taken"); vc.focus(); } else { setError(ver, "dev.version_taken"); ver.focus(); } }
        else if (f.file === "invalid_apk") toast("dev.err_apk", null, "error");
        else if (f.file) toast("dev.err_type", null, "error");
        else if (f.abis === "mismatch") toast("dev.err_abi_mismatch", null, "error");
        else if (f.abis) { abe.hidden = false; setI18n(abe, "dev.err_abi"); }
        else if (f.versionCode) { setError(vc, "dev.err_vcode"); vc.focus(); }
        else if (f.minSdk) { setError(sdk, "dev.err_vcode"); sdk.focus(); }
        else if (f.version) { setError(ver, "dev.err_version"); ver.focus(); }
        else showApiError(u, {});
      }).catch(function () { restore(); toast("errors.network", null, "error"); });
    }
  }

  function bindSettings() {
    $("#settings-langs").addEventListener("change", function (e) {
      if (e.target.name === "ui-lang") I.setLanguage(e.target.value);
    });
    $("#settings-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var nm = $("#settings-name").value.trim();
      save("pitara.name", nm);
      if (session.user && nm) {   // real: stored on the server
        var rs = busy($("#settings-submit"), "states.saving");
        api("PATCH", "/api/me", { name: nm, lang: I.getLanguage() }).then(function (r) {
          rs();
          if (r.status === 200) { session.user = r.data.user; updateAuthUI(); toast("settings.saved"); } else toast("auth.server_error", null, "error");
        }).catch(function () { rs(); toast("errors.network", null, "error"); });
      } else fakeRequest($("#settings-submit"), "states.saving", function () { toast("settings.saved"); });
    });
  }

  function bindHelp() {
    $("#help-q").addEventListener("input", function () {
      var q = this.value.trim().toLowerCase(), any = false;
      $$("#faq details").forEach(function (d) {
        var hit = !q || d.textContent.toLowerCase().indexOf(q) > -1;
        d.hidden = !hit; if (hit) any = true;
      });
      $("#faq-empty").hidden = any;
    });
  }

  /* ---------------- Modding Studio ---------------- */
  var SCATS = ["mods", "tutorials", "gameplay", "reviews", "other"];
  var studio = { videos: null, cat: "all", q: "", loading: false, error: false, opener: null };
  function loadStudio() {
    studio.loading = true; studio.error = false; renderStudio();
    api("GET", "/api/studio/videos").then(function (r) {
      studio.loading = false;
      if (r.status === 200) studio.videos = r.data.videos; else studio.error = true;
      renderStudio();
    }).catch(function () { studio.loading = false; studio.error = true; renderStudio(); });
  }
  function videoCard(v) {
    return '<button class="vcard" type="button" data-play="' + v.id + '" aria-label="' + esc(t("studio.play", { title: v.title })) + '">' +
      '<div class="vcard__thumb">' + (v.thumb ? '<img src="' + esc(v.thumb) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : "") +
      '<span class="vcard__tag">' + esc(t("studio.platform_" + v.platform)) + '</span></div><div class="vcard__title">' + esc(v.title) + "</div></button>";
  }
  function renderStudio() {
    $("#studio-chips").innerHTML = ["all"].concat(SCATS).map(function (c) {
      return '<button class="chip" type="button" data-scat="' + c + '" aria-pressed="' + (studio.cat === c) + '">' + esc(t(c === "all" ? "studio.all" : "studio.cat_" + c)) + "</button>";
    }).join("");
    var sc = $("#studio-vcat"), keep = sc.value || SCATS[0];
    sc.innerHTML = SCATS.map(function (c) { return '<option value="' + c + '">' + esc(t("studio.cat_" + c)) + "</option>"; }).join("");
    sc.value = keep;
    var st = $("#studio-status"), rows = $("#studio-rows"), empty = $("#studio-empty");
    if (studio.loading) { st.textContent = t("studio.loading"); rows.innerHTML = ""; empty.hidden = true; return; }
    if (studio.error) { st.textContent = t("studio.load_error"); rows.innerHTML = ""; empty.hidden = true; return; }
    var q = studio.q.trim().toLowerCase();
    var list = (studio.videos || []).filter(function (v) { return (studio.cat === "all" || v.category === studio.cat) && (!q || v.title.toLowerCase().indexOf(q) > -1); });
    st.textContent = t("studio.count", { count: list.length });
    empty.hidden = list.length > 0;
    rows.innerHTML = SCATS.map(function (c) {
      var vs = list.filter(function (v) { return v.category === c; });
      if (!vs.length) return "";
      return '<section class="vrow" aria-labelledby="vr-' + c + '"><h2 id="vr-' + c + '">' + esc(t("studio.cat_" + c)) + '</h2><div class="vrow__track">' + vs.map(videoCard).join("") + "</div></section>";
    }).join("");
  }
  function openPlayer(v) {
    var d = $("#player"), body = $("#player-body"), note = $("#player-note");
    $("#player-title").textContent = v.title;
    body.innerHTML = "";
    if (v.embedUrl) {
      var f = document.createElement("iframe");
      f.src = v.embedUrl; f.title = v.title; f.allow = "encrypted-media; picture-in-picture; fullscreen"; f.setAttribute("allowfullscreen", ""); f.referrerPolicy = "strict-origin-when-cross-origin";
      body.appendChild(f); body.hidden = false; note.hidden = true;
    } else { body.hidden = true; note.hidden = false; }
    $("#player-open").href = v.url;
    studio.opener = document.activeElement;
    if (d.showModal) d.showModal(); else d.setAttribute("open", "");
  }
  function bindStudio() {
    var d = $("#player");
    $("#player-close").addEventListener("click", function () { d.close(); });
    d.addEventListener("click", function (e) { if (e.target === d) d.close(); });
    d.addEventListener("close", function () { $("#player-body").innerHTML = ""; if (studio.opener && studio.opener.focus) studio.opener.focus(); });
    $("#studio-q").addEventListener("input", function () { studio.q = this.value; renderStudio(); });
    var form = $("#studio-form"), url = $("#studio-url"), title = $("#studio-vtitle");
    [url, title].forEach(function (i) { i.addEventListener("input", function () { clearError(i); }); });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      [url, title].forEach(clearError);
      if (!session.user) { toast("studio.login_needed", null, "info"); return; }
      if (!/^https:\/\/\S+$/.test(url.value.trim())) setError(url, "studio.err_url");
      var len = title.value.trim().length;
      if (!len) setError(title, "validation.required"); else if (len < 3 || len > 100) setError(title, "studio.err_title");
      var bad = firstInvalid(form);
      if (bad) { bad.focus(); return; }
      var restore = busy($("#studio-submit"), "states.sending");
      api("POST", "/api/studio/videos", { url: url.value.trim(), title: title.value.trim(), category: $("#studio-vcat").value }).then(function (r) {
        restore();
        if (r.status === 201) { toast(r.data.status === "approved" ? "studio.sent_live" : "studio.sent_pending"); form.reset(); if (r.data.status === "approved") loadStudio(); }
        else if (r.status === 409) { setError(url, "studio.err_taken"); url.focus(); }
        else if (r.data && r.data.fields && r.data.fields.url) { setError(url, "studio.err_url"); url.focus(); }
        else if (r.data && r.data.fields && r.data.fields.title) { setError(title, "studio.err_title"); title.focus(); }
        else toast("auth.server_error", null, "error");
      }).catch(function () { restore(); toast("errors.network", null, "error"); });
    });
  }

  /* ---------------- router ---------------- */
  var VIEWS = ["home", "app", "wishlist", "collection", "notifications", "developer", "dev-app", "admin", "collections", "profile", "u", "discover", "analytics", "studio", "login", "settings", "verify", "confirm-email", "help", "legal", "notfound"];
  var firstRoute = true;

  function parseHash() {
    var h = location.hash;
    if (!h || h === "#") return ["home"];
    if (h.indexOf("#/") !== 0) return null; // in-page anchors (e.g. skip link) are not routes
    var qi = h.indexOf("?");
    state.query = new URLSearchParams(qi > -1 ? h.slice(qi + 1) : "");
    if (qi > -1) h = h.slice(0, qi);
    return h.slice(2).split("/").map(function (p) { try { return decodeURIComponent(p); } catch (e) { return p; } });
  }

  function route() {
    var parts = parseHash();
    if (!parts) return;
    var view = parts[0] || "home", arg = parts[1] || "";
    if (VIEWS.indexOf(view) === -1) view = "notfound";
    if (view === "developer" && arg === "app") { view = "dev-app"; arg = parts[2] || ""; }
    else if (view === "u") { view = "profile"; arg = parts[1] || ""; }
    else if (view === "dev-app" || view === "profile") view = "notfound";   // reachable only through #/developer/app/<id> and #/u/<handle>
    if (view === "app" && !appById(arg)) view = "notfound";
    if (view === "home") {
      var valid = ["all", "apps"].concat(CATS);
      state.cat = valid.indexOf(arg) > -1 ? arg : "all";
    }
    state.view = view; state.arg = arg;

    $$(".view").forEach(function (v) { v.hidden = v.getAttribute("data-view") !== view; });
    if (view === "login") {
      $$("[data-auth]").forEach(function (p) { p.hidden = p.getAttribute("data-auth") !== (["signup", "forgot", "reset"].indexOf(arg) > -1 ? arg : "login"); });
    }
    renderCurrent();
    updateNav();
    updateTitle();
    closeMenu();

    var heading = $(".view:not([hidden]) h1[tabindex], .view:not([hidden]) [data-auth]:not([hidden]) h1");
    if (!firstRoute) {
      window.scrollTo(0, 0);
      if (heading) heading.focus({ preventScroll: true });
    }
    markReveals($(".view:not([hidden])"));
    firstRoute = false;
  }

  /* ---------------- motion: scroll reveal (opacity/transform via CSS; skipped for reduced-motion) ---------------- */
  var revealIO = null;
  function markReveals(scope) {
    if (!scope) return;
    var calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var els = $$(".card, .stat, .topic, .banner, .notes li, .trust-panel, .info > div, .empty, .panel", scope);
    if (calm || !("IntersectionObserver" in window)) { els.forEach(function (el) { el.classList.add("in"); }); return; }
    if (!revealIO) {
      revealIO = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add("in"); revealIO.unobserve(en.target); } });
      }, { threshold: 0.08, rootMargin: "0px 0px -4% 0px" });
    }
    els.forEach(function (el) {
      if (el.hasAttribute("data-reveal")) return;
      var idx = Array.prototype.indexOf.call(el.parentNode.children, el);
      el.style.setProperty("--i", Math.min(idx, 8));
      el.setAttribute("data-reveal", "");
      revealIO.observe(el);
    });
  }

  function popHearts(id) {
    $$('[data-wish="' + id + '"]').forEach(function (el) {
      el.classList.remove("pop"); void el.offsetWidth; el.classList.add("pop");
      setTimeout(function () { el.classList.remove("pop"); }, 500);
    });
  }

  function renderCurrent() {
    switch (state.view) {
      case "home": renderHome(); break;
      case "app": renderApp(appById(state.arg)); break;
      case "wishlist": case "collection": renderLists(); break;
      case "notifications": renderNotes(); break;
      case "developer": loadDev(); break;
      case "studio": if (studio.videos === null && !studio.loading) loadStudio(); else renderStudio(); break;
      case "settings": renderSettings(); break;
    }
    renderBell();
    if (window.PITARA_HOOK) window.PITARA_HOOK(state.view, state.arg, state.query);
  }

  function updateNav() {
    var key = (state.view === "dev-app" ? "developer" : state.view) + (state.view === "home" && state.cat !== "all" ? "/" + state.cat : "");
    $$("[data-nav]").forEach(function (a) {
      if (a.getAttribute("data-nav") === key) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
  }

  var TITLE_KEYS = {
    "dev-app": "ded.title", collections: "coll.title", discover: "disc.title", analytics: "ana.title", profile: "prof.title", wishlist: "lists.wishlist_title", collection: "lists.collection_title", notifications: "notifications.title", developer: "dev.title", studio: "studio.title",
    verify: "acct.verify_title", "confirm-email": "acct.confirm_title", admin: "admin.title", settings: "settings.title", help: "help.title", legal: "legal.title", notfound: "errors.not_found_title"
  };
  function updateTitle() {
    var v = state.view, name;
    if (v === "home") { document.title = t("meta.title"); return; }
    if (v === "app") name = appById(state.arg).name;
    else if (v === "profile") name = "@" + state.arg;
    else if (v === "login") name = t(state.arg === "signup" ? "auth.signup_btn" : "auth.login_btn");
    else name = t(TITLE_KEYS[v]);
    document.title = name + " · Pitara";
  }

  /* ---------------- mobile menu ---------------- */
  function menuLabel(open) {
    var b = $("#menu-toggle");
    b.setAttribute("aria-label", t(open ? "a11y.menu_close" : "a11y.menu_open"));
    $("use", b).setAttribute("href", open ? "#i-close" : "#i-menu");
  }
  function closeMenu() {
    var nav = $("#site-nav");
    nav.classList.remove("is-open");
    $("#menu-toggle").setAttribute("aria-expanded", "false");
    menuLabel(false);
  }

  /* ---------------- events ---------------- */
  function bindGlobal() {
    $("#skip-link").addEventListener("click", function (e) { e.preventDefault(); $("#main").focus(); });

    $("#menu-toggle").addEventListener("click", function () {
      var open = !$("#site-nav").classList.contains("is-open");
      $("#site-nav").classList.toggle("is-open", open);
      this.setAttribute("aria-expanded", String(open));
      menuLabel(open);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && $("#site-nav").classList.contains("is-open")) { closeMenu(); $("#menu-toggle").focus(); }
    });

    // search
    var q = $("#q");
    $("#search-form").addEventListener("submit", function (e) { e.preventDefault(); state.q = q.value; state.expanded = true; renderHome(); });
    q.addEventListener("input", function () { state.q = q.value; renderHome(); });
    $("#cta-explore").addEventListener("click", function (e) { e.preventDefault(); $("#chips").scrollIntoView({ behavior: "smooth", block: "start" }); });
    $("#verified-only").addEventListener("change", function () { state.verifiedOnly = this.checked; renderHome(); });
    $("#more-btn").addEventListener("click", function () {
      state.expanded = true;
      renderHome();
      var firstNew = $$("#grid .card__link")[4]; // keep keyboard focus where the new items begin
      if (firstNew) firstNew.focus();
    });

    // delegated clicks
    document.addEventListener("click", function (e) {
      var chip = e.target.closest("[data-cat]");
      if (chip) { location.hash = chip.getAttribute("data-cat") === "all" ? "#/home" : "#/home/" + chip.getAttribute("data-cat"); return; }

      var dv = e.target.closest("[data-dlver]");
      if (dv) { var da = appById(state.arg); if (da) startDownload(da, dv.getAttribute("data-dlver")); return; }

      var wish = e.target.closest("[data-wish]");
      if (wish) { toggleWish(wish.getAttribute("data-wish")); return; }

      var dl = e.target.closest("[data-download]");
      if (dl) {
        var a = appById(dl.getAttribute("data-download"));
        if (live && a.versionId) { startDownload(a, a.versionId); return; }   // real file; server tracks it and sends the SHA-256 header
        if (state.collection.indexOf(a.id) === -1) { state.collection.push(a.id); save("pitara.collection", state.collection); }
        toast("app.download_started", { name: a.name });
        return;
      }

      var rep = e.target.closest("[data-report]");
      if (rep) {
        var ra = appById(rep.getAttribute("data-report"));
        if (live && ra && ra.versionId) {
          if (!session.user) { toast("trust.report_login", null, "info"); return; }
          window.PITARA_UI.ask({ title: "trust.report_title", params: { name: ra.name }, confirm: "trust.report", fields: [
            { name: "reason", type: "select", label: "moderation.col_reason", value: "other", options: ["misleading", "impersonation", "broken", "malware", "copyright", "other"].map(function (x) { return { value: x, label: t("moderation.reason_" + x) }; }) },
            { name: "note", type: "textarea", label: "trust.report_note", maxLength: 500 }],
            run: function (v) {
              return api("POST", "/api/apps/" + encodeURIComponent(ra.id) + "/report", { reason: v.reason, note: v.note }).then(function (r) { return r.status === 201 ? { ok: true } : { ok: false, error: r.status === 429 ? "auth.rate_limited" : "auth.server_error" }; });
            } }).then(function (ok) { if (ok) toast("trust.reported", null, "info"); });
        } else toast("trust.reported", null, "info");
        return;
      }

      var rve = e.target.closest("[data-rev-edit]"), rvd = e.target.closest("[data-rev-del]"), rvr = e.target.closest("[data-rev-report]");
      if (rve || rvd || rvr) {
        var rid = (rve || rvd || rvr).getAttribute(rve ? "data-rev-edit" : rvd ? "data-rev-del" : "data-rev-report"), card = $('[data-rev="' + rid + '"]'), refresh = function () { loadCatalog().then(function () { if (state.view === "app" && appById(state.arg)) renderApp(appById(state.arg)); }); };
        if (rve) window.PITARA_UI.ask({ title: "rv.edit_title", confirm: "settings.save", fields: [
          { name: "rating", type: "select", label: "app.review_rating", value: card.getAttribute("data-rating"), options: [5, 4, 3, 2, 1].map(function (n) { return { value: n, label: "\u2605".repeat(n) }; }) },
          { name: "body", type: "textarea", label: "app.review_body", maxLength: 1000, value: ($(".rev__body", card) || {}).textContent || "" }],
          run: function (v) { return api("PATCH", "/api/reviews/" + rid, { rating: Number(v.rating), body: v.body }).then(function (r) { return r.status === 200 ? { ok: true } : { ok: false, error: "auth.server_error" }; }); } }).then(function (ok) { if (ok) { toast("rv.saved"); refresh(); } });
        else if (rvd) window.PITARA_UI.ask({ title: "rv.delete_title", text: t("rv.delete_text"), confirm: "rv.delete", danger: true,
          run: function () { return api("DELETE", "/api/reviews/" + rid).then(function (r) { return r.status === 200 ? { ok: true } : { ok: false, error: "auth.server_error" }; }); } }).then(function (ok) { if (ok) { toast("rv.deleted"); refresh(); } });
        else window.PITARA_UI.ask({ title: "rv.report_title", confirm: "rv.report", fields: [
          { name: "reason", type: "select", label: "moderation.col_reason", value: "spam", options: ["spam", "abuse", "offtopic", "other"].map(function (x) { return { value: x, label: t("rv.reason_" + x) }; }) },
          { name: "note", type: "textarea", label: "trust.report_note", maxLength: 300 }],
          run: function (v) { return api("POST", "/api/reviews/" + rid + "/report", { reason: v.reason, note: v.note }).then(function (r) { return r.status === 201 ? { ok: true } : { ok: false, error: r.status === 409 ? "rv.err_already_reported" : r.status === 403 ? "rv.err_own_review" : "auth.server_error" }; }); } }).then(function (ok) { if (ok) toast("rv.reported", null, "info"); });
        return;
      }

      var rv = e.target.closest("[data-review]");
      if (rv) {
        var rapp = appById(state.arg);
        api("POST", "/api/apps/" + encodeURIComponent(rapp.id) + "/reviews", { rating: Number($("#rev-rating").value), body: $("#rev-body").value.trim() }).then(function (r) {
          if (r.status === 200) { toast("app.review_saved"); loadCatalog().then(function () { if (state.view === "app" && appById(state.arg)) renderApp(appById(state.arg)); }); }
          else if (r.data && r.data.error === "own_app") toast("app.review_own", null, "error");
          else if (r.data && r.data.error === "review_removed") toast("rv.err_removed", null, "error");
          else toast("auth.server_error", null, "error");
        }).catch(function () { toast("errors.network", null, "error"); });
        return;
      }

      var sc = e.target.closest("[data-scat]");
      if (sc) { studio.cat = sc.getAttribute("data-scat"); renderStudio(); return; }
      var pl = e.target.closest("[data-play]");
      if (pl) { var pv = (studio.videos || []).filter(function (x) { return String(x.id) === pl.getAttribute("data-play"); })[0]; if (pv) openPlayer(pv); return; }
    });

    $("#mark-read").addEventListener("click", function () {
      state.notes.forEach(function (n) { n.read = true; });
      if (session.user && live) api("POST", "/api/me/notifications/read", {}).catch(function () {});
      renderNotes();
      $("#notifications-title").focus({ preventScroll: true });
    });

    $("#notes-more").addEventListener("click", function () {
      var last = state.notes[state.notes.length - 1];
      if (!last || !last.id) return;
      api("GET", "/api/me/notifications?before=" + last.id).then(function (r) {
        if (r.status !== 200) return;
        state.notes = state.notes.concat(r.data.notifications.map(mapNote)); state.notesMore = !!r.data.hasMore; renderNotes();
      }).catch(function () { toast("errors.network", null, "error"); });
    });
    $("#notes-clear").addEventListener("click", function () {
      if (!session.user) return;
      api("DELETE", "/api/me/notifications").then(function (r) {
        if (r.status !== 200) return;
        state.notes = state.notes.filter(function (n) { return !n.read; }); renderNotes(); toast("acct.notes_cleared");
      }).catch(function () { toast("errors.network", null, "error"); });
    });

    window.addEventListener("offline", function () { toast("errors.network", null, "error"); });
    window.addEventListener("online", function () { toast("errors.back_online", null, "info"); });
    window.addEventListener("unhandledrejection", function () { toast("errors.generic", null, "error"); });
    window.addEventListener("hashchange", route);
  }

  function onLanguageChange() {
    renderCurrent();
    updateTitle();
    menuLabel($("#site-nav").classList.contains("is-open"));
    // views that are not visible re-render on next visit; keep dev form controls in sync always
    if (state.view !== "developer") { /* selects rebuilt when entering */ }
  }

  /* bridge for js/portal.js (account / security / verification screens) */
  window.PITARA = {
    api: api, toast: toast, esc: esc, t: t, I: I, session: session, setI18n: setI18n,
    refreshSession: function () { return loadSession().then(function () { afterAuthChange(); }); },
    isLive: function () { return live; },
    catLabel: catLabel, cats: function () { return CATS.slice(); }, reloadCategories: function () { return loadCategories().then(function () { renderCurrent(); }); },
    appById: appById, loadCatalog: function () { return loadCatalog(); }
  };

  /* ---------------- boot ---------------- */
  function boot() {
    I.setGlobalParams({ year: String(new Date().getFullYear()) });
    I.init();
    window.LUMIO_SWITCHER.init();
    bindGlobal(); bindAuth(); bindDev(); bindStudio(); bindSettings(); bindHelp();
    var lo = $("#logout-btn");
    if (lo) lo.addEventListener("click", function () {
      api("POST", "/api/auth/logout", {}).then(function () { session.user = null; afterAuthChange(); toast("auth.signed_out"); location.hash = "#/home"; })
        .catch(function () { toast("errors.network", null, "error"); });
    });
    I.on(onLanguageChange);
    menuLabel(false);
    renderBell();
    Promise.all([loadSession(), loadCatalog(), loadCategories()]).then(function () { afterAuthChange(); route(); });
    updateCounter();
    if (!navigator.onLine) toast("errors.network", null, "error");
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
