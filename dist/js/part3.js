/*
 * Pitara Part 3: dynamic home sections, discovery page (#/discover/<filters>), share button + anonymous view events,
 * analytics page (#/analytics) with trend charts + admin curation, Modding Studio "my submissions".
 * All data comes from real API calls; empty sections stay hidden; nothing is invented.
 */
(function () {
  "use strict";
  var P = window.PITARA;
  if (!P) return;
  var t = P.t, esc = P.esc, api = P.api, I = P.I;
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function reveal(root) { $$(".panel", root).forEach(function (el) { el.classList.add("in"); }); }
  function num(n) { return I.formatNumber(n); }
  var st = { uid: null, home: null, homeAt: 0, facets: null, discSeq: 0, discLang: "", ana: { scope: "mine", days: 30 }, viewed: null };

  /* ---------- shared card ---------- */
  function icon(a) {
    return a.icon ? '<img class="rail__icon" src="' + esc(a.icon) + '" alt="" width="48" height="48" loading="lazy">' : '<span class="rail__icon rail__icon--fallback" aria-hidden="true">' + esc((a.name || "?").charAt(0).toUpperCase()) + "</span>";
  }
  function card(a, extra) {
    return '<li class="rail__item"><a class="rail__card" href="#/app/' + encodeURIComponent(a.slug) + '">' + icon(a) +
      '<span class="rail__text"><strong>' + esc(a.name) + "</strong><span class=\"muted\">" + esc(P.catLabel(a.category)) + (a.developerVerified ? " · ✓ " + esc(t("hs.verified_badge")) : "") + "</span>" +
      (a.rating ? '<span class="muted"><span aria-hidden="true">★ </span>' + esc(I.formatNumber(a.rating, { minimumFractionDigits: 1, maximumFractionDigits: 1 })) + "</span>" : "") + "</span></a>" + (extra || "") + "</li>";
  }
  function track(kind, slug) {
    try {
      if (localStorage.getItem("pitara.noanalytics") === "1" || navigator.doNotTrack === "1") return;
      api("POST", "/api/events", { kind: kind, slug: slug }).catch(function () {});
    } catch (e) { /* storage blocked: skip */ }
  }

  /* ---------- home sections ---------- */
  function section(key, items, mapper) {
    if (!items || !items.length) return "";
    return '<section class="panel hs" aria-labelledby="hs-' + key + '"><h2 id="hs-' + key + '">' + esc(t("hs." + (key === "picks" ? "picks" : key))) + '</h2><ul class="rail">' + items.map(mapper || function (a) { return card(a); }).join("") + "</ul></section>";
  }
  function reasonText(r) {
    if (!r) return "";
    return r.rule === "category" ? t("hs.why_category", { category: P.catLabel(r.category) }) : t("hs.why_tag", { tag: r.tag });
  }
  function drawHome(root) {
    var h = st.home; if (!h) return;
    var html = section("featured", h.featured) + section("recommended", h.recommended, function (a) {
      return card(a, '<p class="muted hs__why">' + esc(reasonText(a.reason)) + '</p><button type="button" class="btn btn--ghost btn--small" data-hs="dismiss" data-slug="' + esc(a.slug) + '" aria-label="' + esc(t("hs.rec_dismiss_label", { name: a.name })) + '">' + esc(t("hs.rec_dismiss")) + "</button>");
    });
    if (h.loggedIn) {
      html += '<div class="hs__controls">' + (h.recommendedEnabled
        ? '<button type="button" class="btn btn--ghost btn--small" data-hs="rec-off">' + esc(t("hs.rec_off")) + '</button> <button type="button" class="btn btn--ghost btn--small" data-hs="rec-reset">' + esc(t("hs.rec_reset")) + "</button>"
        : '<p class="muted">' + esc(t("hs.rec_off_note")) + '</p><button type="button" class="btn btn--ghost btn--small" data-hs="rec-on">' + esc(t("hs.rec_on")) + "</button>") + "</div>";
    }
    html += section("trending", h.trending) + section("recent", h.recent) + section("picks", h.editorsPicks) + section("verified", h.verified) + section("updates", h.updates);
    if (h.popularCategories && h.popularCategories.length) html += '<section class="panel hs" aria-labelledby="hs-categories"><h2 id="hs-categories">' + esc(t("hs.categories")) + '</h2><div class="chips">' + h.popularCategories.map(function (c) {
      return '<a class="chip" href="#/discover/cat=' + encodeURIComponent(c.slug) + '">' + esc(P.catLabel(c.slug)) + " (" + esc(num(c.count)) + ")</a>";
    }).join("") + "</div></section>";
    if (h.developers && h.developers.length) html += '<section class="panel hs" aria-labelledby="hs-developers"><h2 id="hs-developers">' + esc(t("hs.developers")) + '</h2><ul class="rail">' + h.developers.map(function (d) {
      var inner = '<span class="rail__icon rail__icon--fallback" aria-hidden="true">' + esc(d.name.charAt(0).toUpperCase()) + '</span><span class="rail__text"><strong>' + esc(d.name) + "</strong><span class=\"muted\">" + (d.verified ? "✓ " + esc(t("hs.verified_badge")) + " · " : "") + esc(t("hs.apps_n", { count: d.appCount })) + "</span></span>";
      return '<li class="rail__item">' + (d.handle ? '<a class="rail__card" href="#/u/' + encodeURIComponent(d.handle) + '">' + inner + "</a>" : '<span class="rail__card">' + inner + "</span>") + "</li>";
    }).join("") + "</ul></section>";
    root.innerHTML = html; reveal(root);
  }
  function homeHook(arg) {
    var hero = $('.view[data-view="home"] .hero'); if (!hero) return;
    var root = $("#home-sections");
    if (!root) {
      root = document.createElement("div"); root.id = "home-sections"; root.className = "container hs-wrap";
      root.addEventListener("click", onHomeClick); hero.parentNode.insertBefore(root, hero.nextSibling);
    }
    if (arg) { root.hidden = true; return; }          // category pages keep the normal catalogue only
    root.hidden = false;
    if (st.home && Date.now() - st.homeAt < 30000) { drawHome(root); return; }
    api("GET", "/api/home").then(function (r) { if (r.status === 200) { st.home = r.data; st.homeAt = Date.now(); drawHome(root); } }).catch(function () {});
  }
  function refreshHome() { st.home = null; st.homeAt = 0; homeHook(""); }
  function onHomeClick(e) {
    var b = e.target.closest("[data-hs]"); if (!b) return;
    var a = b.getAttribute("data-hs"), p;
    if (a === "dismiss") p = api("POST", "/api/me/recommendations/dismiss", { slug: b.getAttribute("data-slug") });
    else if (a === "rec-off") p = api("PUT", "/api/me/recommendations", { enabled: false });
    else if (a === "rec-on") p = api("PUT", "/api/me/recommendations", { enabled: true });
    else if (a === "rec-reset") p = api("DELETE", "/api/me/recommendations/dismissed").then(function (r) { if (r.status === 200) P.toast("hs.rec_reset_done", { count: r.data.cleared }); return r; });
    if (!p) return;
    b.disabled = true;
    p.then(function (r) { if (r.status === 200) refreshHome(); else { b.disabled = false; P.toast("auth.server_error", null, "error"); } }).catch(function () { b.disabled = false; P.toast("errors.network", null, "error"); });
  }

  /* ---------- discover ---------- */
  var ANDROID = [[26, "Android 8.0"], [28, "Android 9"], [29, "Android 10"], [30, "Android 11"], [31, "Android 12"], [33, "Android 13"], [34, "Android 14"], [35, "Android 15"]];
  function parseArg(arg) {
    var o = {}; String(arg || "").split("&").forEach(function (kv) { var i = kv.indexOf("="); if (i > 0) { try { o[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); } catch (e) { /* ignore bad escape */ } } });
    return o;
  }
  function buildArg(o) { return Object.keys(o).filter(function (k) { return o[k] !== "" && o[k] != null && !(k === "page" && o[k] === "1"); }).map(function (k) { return k + "=" + encodeURIComponent(o[k]); }).join("&"); }
  function opt(v, l, sel) { return '<option value="' + esc(v) + '"' + (String(sel) === String(v) ? " selected" : "") + ">" + esc(l) + "</option>"; }
  function drawDiscoverForm(root, f) {
    var any = t("disc.any");
    var f2 = st.facets || { tags: [], platforms: [] };
    root.innerHTML = '<p class="muted">' + esc(t("disc.intro")) + '</p><form class="panel form disc__form" id="disc-form" novalidate>' +
      '<div class="disc__grid">' +
      '<div class="field"><label for="d-q">' + esc(t("disc.q")) + '</label><input id="d-q" name="q" type="search" maxlength="60" value="' + esc(f.q || "") + '"></div>' +
      '<div class="field"><label for="d-sort">' + esc(t("disc.sort")) + '</label><select id="d-sort" name="sort">' + [["updated", "sort_updated"], ["new", "sort_new"], ["name", "sort_name"], ["rating", "sort_rating"], ["downloads", "sort_downloads"]].map(function (s) { return opt(s[0], t("disc." + s[1]), f.sort || "updated"); }).join("") + "</select></div>" +
      '<div class="field"><label for="d-cat">' + esc(t("disc.category")) + '</label><select id="d-cat" name="cat">' + opt("", any, f.cat || "") + P.cats().map(function (c) { return opt(c, P.catLabel(c), f.cat || ""); }).join("") + "</select></div>" +
      '<div class="field"><label for="d-tag">' + esc(t("disc.tag")) + '</label><select id="d-tag" name="tag">' + opt("", any, f.tag || "") + f2.tags.map(function (x) { return opt(x.tag, x.tag + " (" + x.n + ")", f.tag || ""); }).join("") + "</select></div>" +
      '<div class="field"><label for="d-platform">' + esc(t("disc.platform")) + '</label><select id="d-platform" name="platform">' + opt("", any, f.platform || "") + f2.platforms.map(function (x) { return opt(x, x, f.platform || ""); }).join("") + "</select></div>" +
      '<div class="field"><label for="d-sdk">' + esc(t("disc.android_ver")) + '</label><select id="d-sdk" name="minSdk">' + opt("", any, f.minSdk || "") + ANDROID.map(function (a) { return opt(a[0], a[1], f.minSdk || ""); }).join("") + "</select></div>" +
      '<div class="field"><label for="d-dev">' + esc(t("disc.dev")) + '</label><input id="d-dev" name="dev" type="search" maxlength="40" value="' + esc(f.dev || "") + '"></div></div>' +
      '<label class="check"><input type="checkbox" name="verified" value="1"' + (f.verified === "1" ? " checked" : "") + "><span>" + esc(t("disc.verified_only")) + '</span></label>' +
      '<div class="row-actions"><button type="button" class="btn btn--ghost btn--small" id="d-reset">' + esc(t("disc.reset")) + "</button></div></form>" +
      '<p class="muted" id="disc-status" role="status"></p><ul class="disc__list rail rail--grid" id="disc-list"></ul><nav class="disc__pager" id="disc-pager" aria-label="' + esc(t("disc.page", { page: "", pages: "" })).trim() + '"></nav>';
    st.discLang = t("disc.q");
    var form = $("#disc-form", root);
    function go(resetPage) {
      var o = {}; ["q", "sort", "cat", "tag", "platform", "minSdk", "dev"].forEach(function (k) { o[k] = form.elements[k].value.trim(); });
      o.verified = form.elements.verified.checked ? "1" : ""; if (o.sort === "updated") o.sort = "";
      o.page = resetPage ? "1" : (parseArg(location.hash.replace(/^#\/discover\/?/, "")).page || "1");
      var next = "#/discover" + (buildArg(o) ? "/" + buildArg(o) : ""); if (location.hash !== next) location.hash = next;
    }
    form.addEventListener("change", function () { go(true); });
    form.addEventListener("submit", function (e) { e.preventDefault(); go(true); });
    $("#d-reset", root).addEventListener("click", function () { location.hash = "#/discover"; });
    $("#disc-pager", root).addEventListener("click", function (e) {
      var b = e.target.closest("[data-page]"); if (!b) return;
      var o = parseArg(location.hash.replace(/^#\/discover\/?/, "")); o.page = b.getAttribute("data-page"); location.hash = "#/discover/" + buildArg(o);
    });
  }
  function loadDiscover(f) {
    var seq = ++st.discSeq, status = $("#disc-status"), list = $("#disc-list"), pager = $("#disc-pager");
    var q = []; ["q", "sort", "cat", "tag", "platform", "minSdk", "dev", "verified"].forEach(function (k) { if (f[k]) q.push(k + "=" + encodeURIComponent(f[k])); });
    var page = Math.max(1, parseInt(f.page, 10) || 1); q.push("page=" + page, "pageSize=12");
    status.textContent = t("disc.loading");
    api("GET", "/api/apps?" + q.join("&")).then(function (r) {
      if (seq !== st.discSeq || !list) return;
      if (r.status !== 200) { status.textContent = t("auth.server_error"); return; }
      var pages = Math.max(1, Math.ceil(r.data.total / r.data.pageSize));
      status.textContent = r.data.total ? t("disc.results", { count: r.data.total }) : t("disc.none");
      list.innerHTML = r.data.apps.map(function (a) { return card(a); }).join("");
      pager.innerHTML = pages > 1 ? '<button type="button" class="btn btn--ghost btn--small" data-page="' + (page - 1) + '"' + (page <= 1 ? " disabled" : "") + ">" + esc(t("disc.prev")) + '</button> <span class="muted">' + esc(t("disc.page", { page: page, pages: pages })) + '</span> <button type="button" class="btn btn--ghost btn--small" data-page="' + (page + 1) + '"' + (page >= pages ? " disabled" : "") + ">" + esc(t("disc.next")) + "</button>" : "";
    }).catch(function () { if (seq === st.discSeq) status.textContent = t("errors.network"); });
  }
  function discoverHook(arg) {
    var root = $("#discover-root"); if (!root) return;
    var f = parseArg(arg);
    var build = function () { drawDiscoverForm(root, f); loadDiscover(f); };
    if (!st.facets) { api("GET", "/api/discover/facets").then(function (r) { st.facets = r.status === 200 ? r.data : { tags: [], platforms: [] }; root.removeAttribute("data-built"); discoverHook(arg); }).catch(function () { st.facets = { tags: [], platforms: [] }; }); if (!root.getAttribute("data-built")) { root.innerHTML = '<p class="muted">' + esc(t("disc.loading")) + "</p>"; } return; }
    if (root.getAttribute("data-built") !== t("disc.q")) { root.setAttribute("data-built", t("disc.q")); build(); return; }
    var form = $("#disc-form", root);       // same language: keep the form (and focus), sync values from the URL, reload results
    ["q", "cat", "tag", "platform", "minSdk", "dev"].forEach(function (k) { if (form.elements[k] !== document.activeElement) form.elements[k].value = f[k] || ""; });
    form.elements.sort.value = f.sort || "updated"; form.elements.verified.checked = f.verified === "1";
    loadDiscover(f);
  }

  /* ---------- app page: share + anonymous view event ---------- */
  function appHook(slug) {
    var actions = $("#app-detail .detail__actions"); if (!actions) return;
    if (st.viewed !== slug) { st.viewed = slug; track("view", slug); }
    $$("[data-share]", actions).forEach(function (el) { el.parentNode.removeChild(el); });
    var b = document.createElement("button"); b.type = "button"; b.className = "btn btn--ghost"; b.setAttribute("data-share", "1"); b.textContent = t("disc.share");
    actions.insertBefore(b, $("[data-report]", actions));
    b.addEventListener("click", function () {
      var a = P.appById(slug), url = location.href.split("#")[0] + "#/app/" + encodeURIComponent(slug);
      var done = function () { track("share", slug); };
      if (navigator.share) { navigator.share({ title: a ? a.name : "Pitara", url: url }).then(done).catch(function () {}); return; }
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(function () { P.toast("disc.copied"); done(); }).catch(function () { window.prompt(t("disc.share"), url); });
      else window.prompt(t("disc.share"), url);
    });
  }

  /* ---------- analytics ---------- */
  function chart(label, vals, labels) {
    var total = vals.reduce(function (p, c) { return p + c; }, 0), max = Math.max.apply(null, vals.concat([1])), w = 300, h = 80, n = vals.length;
    var pts = vals.map(function (v, i) { return (n > 1 ? i * (w / (n - 1)) : 0).toFixed(1) + "," + (h - 4 - (v / max) * (h - 12)).toFixed(1); }).join(" ");
    return '<figure class="ana__chart"><figcaption><strong>' + esc(label) + "</strong> " + esc(num(total)) + '</figcaption><svg viewBox="0 0 ' + w + " " + h + '" role="img" aria-label="' + esc(t("ana.chart", { metric: label, total: num(total), n: n })) + '" preserveAspectRatio="none"><polyline points="' + pts + '" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>' +
      '<div class="muted ana__axis"><span>' + esc(labels[0]) + "</span><span>" + esc(labels[n - 1]) + "</span></div></figure>";
  }
  function drawAnaData(data) {
    var box = $("#ana-data"); if (!box) return;
    var tot = data.totals, empty = !tot.views && !tot.downloads && !tot.shares;
    box.innerHTML = '<div class="ana__charts">' + chart(t("ana.views"), data.series.views, data.series.labels) + chart(t("ana.downloads"), data.series.downloads, data.series.labels) + chart(t("ana.shares"), data.series.shares, data.series.labels) + "</div>" +
      (empty ? '<p class="muted">' + esc(t("ana.no_data")) + "</p>" : "") +
      (data.apps.length ? '<h3>' + esc(t("ana.per_app")) + '</h3><div class="table-wrap"><table class="table"><thead><tr><th scope="col">' + esc(t("ana.col_app")) + '</th><th scope="col">' + esc(t("ana.views")) + '</th><th scope="col">' + esc(t("ana.downloads")) + "</th></tr></thead><tbody>" + data.apps.map(function (a) {
        return '<tr><td><a class="link" href="#/app/' + encodeURIComponent(a.slug) + '">' + esc(a.name) + "</a></td><td>" + esc(num(a.views)) + "</td><td>" + esc(num(a.downloads)) + "</td></tr>";
      }).join("") + "</tbody></table></div>" : "");
  }
  function loadAna() {
    var site = st.ana.scope === "site";
    api("GET", (site ? "/api/admin/analytics/trends" : "/api/dev/analytics/trends") + "?days=" + st.ana.days).then(function (r) { if (r.status === 200) drawAnaData(r.data); }).catch(function () { P.toast("errors.network", null, "error"); });
  }
  function drawCuration(box) {
    api("GET", "/api/admin/curation").then(function (r) {
      if (r.status !== 200) return;
      var c = r.data;
      box.innerHTML = '<h2>' + esc(t("ana.curation")) + "</h2>" + (c.apps.length ? '<ul class="coll__items">' + c.apps.map(function (a) {
        return "<li><span>" + esc(a.name) + '</span><span class="row-actions"><label class="check"><input type="checkbox" data-cur="featured" data-id="' + a.id + '"' + (a.featured ? " checked" : "") + "><span>" + esc(t("ana.featured")) + '</span></label><label class="check"><input type="checkbox" data-cur="pick" data-id="' + a.id + '"' + (a.editorsPick ? " checked" : "") + "><span>" + esc(t("ana.pick")) + "</span></label></span></li>";
      }).join("") + "</ul>" : "") + (c.developers.length ? '<ul class="coll__items">' + c.developers.map(function (d) {
        return "<li><span>" + esc(d.name) + '</span><label class="check"><input type="checkbox" data-cur="dev" data-id="' + d.id + '"' + (d.featured ? " checked" : "") + "><span>" + esc(t("ana.dev_featured")) + "</span></label></li>";
      }).join("") + "</ul>" : "");
      reveal(box);
      box.onchange = function (e) {
        var cb = e.target.closest("[data-cur]"); if (!cb) return; var k = cb.getAttribute("data-cur"), id = cb.getAttribute("data-id"), want = cb.checked; cb.disabled = true;
        var p = k === "dev" ? api("PUT", "/api/admin/developers/" + id + "/featured", { featured: want }) : api("PUT", "/api/admin/apps/" + id + "/flags", k === "featured" ? { featured: want } : { editorsPick: want });
        p.then(function (r2) { cb.disabled = false; if (r2.status === 200) { P.toast("ana.saved"); st.home = null; } else { cb.checked = !want; P.toast("auth.server_error", null, "error"); } }).catch(function () { cb.disabled = false; cb.checked = !want; P.toast("errors.network", null, "error"); });
      };
    }).catch(function () {});
  }
  function analyticsHook() {
    var root = $("#analytics-root"); if (!root) return;
    var u = P.session.user;
    if (!u) { root.innerHTML = '<div class="empty"><h2>' + esc(t("ana.login_needed")) + '</h2><a class="btn btn--primary" href="#/login">' + esc(t("coll.login")) + "</a></div>"; return; }
    var role = u.role; if (["developer", "admin", "moderator"].indexOf(role) === -1) { root.innerHTML = '<div class="empty"><p>' + esc(t("ana.no_access")) + "</p></div>"; return; }
    var canMine = role === "developer" || role === "admin", canSite = role === "admin" || role === "moderator";
    if (!canMine) st.ana.scope = "site"; else if (!canSite) st.ana.scope = "mine";
    var optout = false; try { optout = localStorage.getItem("pitara.noanalytics") === "1"; } catch (e) { /* ignore */ }
    root.innerHTML = '<section class="panel"><div class="disc__grid">' +
      '<div class="field"><label for="ana-days">' + esc(t("ana.period")) + '</label><select id="ana-days">' + [7, 30, 90].map(function (n) { return opt(n, t("ana.last_days", { n: n }), st.ana.days); }).join("") + "</select></div>" +
      (canMine && canSite ? '<div class="field"><label for="ana-scope">&nbsp;</label><select id="ana-scope" aria-label="' + esc(t("ana.title")) + '">' + opt("mine", t("ana.scope_mine"), st.ana.scope) + opt("site", t("ana.scope_site"), st.ana.scope) + "</select></div>" : "") +
      '</div><div id="ana-data" aria-live="polite"></div><p class="muted">' + esc(t("ana.privacy")) + '</p><label class="check"><input type="checkbox" id="ana-optout"' + (optout ? " checked" : "") + "><span>" + esc(t("ana.optout")) + '</span></label><p class="hint">' + esc(t("ana.optout_note")) + "</p></section>" +
      (role === "admin" ? '<section class="panel" id="ana-cur"></section>' : "");
    reveal(root);
    $("#ana-days").addEventListener("change", function (e) { st.ana.days = Number(e.target.value); loadAna(); });
    var sc = $("#ana-scope"); if (sc) sc.addEventListener("change", function (e) { st.ana.scope = e.target.value; loadAna(); });
    $("#ana-optout").addEventListener("change", function (e) { try { localStorage.setItem("pitara.noanalytics", e.target.checked ? "1" : "0"); } catch (x) { /* ignore */ } });
    loadAna(); if (role === "admin") drawCuration($("#ana-cur"));
  }

  /* ---------- Modding Studio: my submissions ---------- */
  function studioHook() {
    var wrap = $('.view[data-view="studio"] .container'); if (!wrap) return;
    var box = $("#studio-mine");
    if (!P.session.user) { if (box) box.hidden = true; return; }
    if (!box) { box = document.createElement("section"); box.id = "studio-mine"; box.className = "panel"; var lead = $(".lead", wrap); wrap.insertBefore(box, lead ? lead.nextSibling : wrap.firstChild); }
    box.hidden = false;
    api("GET", "/api/studio/mine").then(function (r) {
      if (r.status !== 200) { box.hidden = true; return; }
      var d = r.data;
      box.innerHTML = "<h2>" + esc(t("sdash.title")) + '</h2><p class="muted">' + ["pending", "approved", "rejected"].map(function (s) { return esc(t("sdash." + s)) + ": " + esc(num(d.counts[s])); }).join(" · ") + "</p>" +
        (d.videos.length ? '<ul class="coll__items">' + d.videos.map(function (v) { return '<li><a class="link" href="' + esc(v.url) + '" target="_blank" rel="noopener noreferrer">' + esc(v.title) + '</a><span class="coll__tag">' + esc(t("sdash." + v.status)) + "</span></li>"; }).join("") + "</ul>" : '<p class="muted">' + esc(t("sdash.none")) + "</p>");
      reveal(box);
    }).catch(function () { box.hidden = true; });
  }

  /* ---------- hook ---------- */
  var prev = window.PITARA_HOOK;
  window.PITARA_HOOK = function (view, arg, query) {
    if (prev) prev(view, arg, query);
    var u = P.session.user, uid = u ? u.id : null;
    if (uid !== st.uid) { st.uid = uid; st.home = null; st.homeAt = 0; }
    $$("[data-user-only]").forEach(function (el) { el.hidden = !u; });
    if (view === "home") homeHook(arg || "");
    else if (view === "discover") discoverHook(arg || "");
    else if (view === "app") appHook(arg);
    else if (view === "analytics") analyticsHook();
    else if (view === "studio") studioHook();
  };
})();
