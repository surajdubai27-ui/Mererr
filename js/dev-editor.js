/*
 * Pitara developer app editor  (#/developer/app/<id>)
 * Metadata, icon + screenshots, releases (stage badges + per-stage actions), reviewer feedback, takedown banner.
 * Every action calls the real /api/dev/* routes; permissions are enforced by the server, the UI only mirrors them.
 */
(function () {
  "use strict";
  var P = window.PITARA, U = window.PITARA_UI;
  if (!P) return;
  var t = P.t, esc = P.esc, api = P.api, toast = P.toast;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var root, st = { id: null, app: null, loading: false, edit: null, hist: {}, draft: null, notice: "", showUnverified: false, mediaErr: "" };
  var EDITABLE = ["draft", "changes_requested", "rejected"];
  var ABIS = ["arm64-v8a", "armeabi-v7a", "x86", "x86_64"];

  function fmtSize(b) { return !b ? "" : b >= 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB"; }
  function fld(id, label, type, val, extra) { return '<div class="field"><label for="' + id + '">' + esc(t(label)) + '</label><input id="' + id + '" type="' + type + '" value="' + esc(val == null ? "" : val) + '" ' + (extra || "") + ' aria-describedby="' + id + '-error"><p class="error" id="' + id + '-error" role="alert" hidden></p></div>'; }
  function ferr(id, key) { var el = document.getElementById(id), er = document.getElementById(id + "-error"); if (el) { if (key) el.setAttribute("aria-invalid", "true"); else el.removeAttribute("aria-invalid"); } if (er) { er.hidden = !key; er.textContent = key ? t(key) : ""; } }
  function stageBadge(s) { return '<span class="status stage stage--' + esc(s) + '">' + esc(t("ded.stage_" + s)) + "</span>"; }

  /* ---------- error mapping ---------- */
  function failKey(r) {
    var d = r.data || {}, f = d.fields || {}, code = d.error;
    if (r.status === 429) return "auth.rate_limited";
    if (r.status === 413) return "dev.err_size";
    if (r.status === 403 && code === "email_unverified") { st.showUnverified = true; return "ded.err_email_unverified"; }
    if (r.status === 403 && code === "app_suspended") return "ded.err_suspended";
    if (r.status === 422 && code === "scan_failed") return "ded.err_scan_failed";
    if (r.status === 410) return "ded.err_file_missing";
    if (code === "too_many") return "ded.err_too_many";
    if (["not_editable", "not_submittable", "not_withdrawable", "not_deletable", "not_approved", "published_app"].indexOf(code) > -1) return "ded.err_state";
    if (f.file === "invalid_apk") return "dev.err_apk";
    if (f.file === "invalid_type") return "dev.err_type";
    if (f.file === "invalid_image") return "ded.err_invalid_image";
    if (f.file === "not_square") return "ded.err_not_square";
    if (f.file === "bad_dimensions") return "ded.err_bad_dimensions";
    if (f.abis === "mismatch") return "dev.err_abi_mismatch";
    if (f.versionCode === "taken") return "dev.code_taken";
    if (f.version === "taken") return "dev.version_taken";
    return "auth.server_error";
  }
  function notice(key) { st.notice = key || ""; var n = $("#ed-notice"); if (!n) return; n.hidden = !key; n.innerHTML = key ? esc(t(key)) + (st.showUnverified ? ' <button class="link" type="button" data-p-act="resend">' + esc(t("acct.resend")) + "</button>" : "") : ""; if (key) n.scrollIntoView({ block: "nearest" }); }
  function fail(r) { st.showUnverified = false; notice(failKey(r)); }

  /* ---------- load + render ---------- */
  function load() {
    st.loading = true; draw();
    return api("GET", "/api/dev/apps/" + encodeURIComponent(st.id)).then(function (r) {
      st.loading = false;
      st.app = r.status === 200 ? r.data.app : (r.status === 404 ? "404" : null);
      draw();
    }).catch(function () { st.loading = false; st.app = null; draw(); toast("errors.network", null, "error"); });
  }
  function gate() {
    var u = P.session.user;
    if (!u) return "dev.login_needed";
    if (u.role !== "developer" && u.role !== "admin") return "dev.not_developer";
    if (!P.isLive()) return "ded.needs_server";
    return null;
  }
  function metaVal(k) { return st.draft && st.draft[k] !== undefined ? st.draft[k] : null; }
  function captureDraft() {
    var f = $("#ed-meta"); if (!f) return;
    st.draft = { name: $("#ed-name").value, shortDesc: $("#ed-short").value, description: $("#ed-desc").value, descLang: $("#ed-lang").value, category: $("#ed-cat").value, tags: $("#ed-tags").value, features: $("#ed-feat").value };
  }
  function draw() {
    if (!root) return;
    captureDraft();
    var g = gate(), a = st.app;
    var title = $("#dev-app-title");
    if (g) { root.innerHTML = '<p class="panel in" role="status">' + esc(t(g)) + "</p>"; return; }
    if (st.loading && !a) { root.innerHTML = '<p class="muted" role="status">' + esc(t("ded.loading")) + "</p>"; return; }
    if (a === "404") { root.innerHTML = '<p class="panel in" role="status">' + esc(t("ded.not_found")) + "</p>"; return; }
    if (!a) { root.innerHTML = '<p class="panel in" role="alert">' + esc(t("auth.server_error")) + ' <button class="link" type="button" data-ed="reload">' + esc(t("ded.retry")) + "</button></p>"; return; }
    if (title) { title.removeAttribute("data-i18n"); title.textContent = a.name; }
    root.innerHTML = '<p class="meta-line">' + stageBadge(a.status === "suspended" ? "suspended" : a.status === "approved" ? "published" : a.status === "rejected" ? "rejected" : a.status === "draft" ? "draft" : "submitted") + (a.verified ? ' <span class="badge">' + esc(t("ded.verified_app")) + "</span>" : "") + "</p>" +
      (a.takedownReason ? '<div class="banner banner--warn panel in" role="alert"><strong>' + esc(t("ded.takedown_title")) + "</strong> " + esc(a.takedownReason) + "</div>" : "") +
      '<p class="error panel in" id="ed-notice" role="alert" ' + (st.notice ? "" : "hidden") + ">" + (st.notice ? esc(t(st.notice)) : "") + "</p>" +
      metaHTML(a) + mediaHTML(a) + versionsHTML(a);
    Array.prototype.forEach.call(root.querySelectorAll(".panel"), function (el) { el.classList.add("in"); });
    var lang = $("#ed-desc"); if (lang) { var m = P.I.getMeta($("#ed-lang").value); if (m) lang.setAttribute("lang", m.htmlLang); }
    if (st.notice && st.showUnverified) notice(st.notice);
  }

  /* ---------- metadata ---------- */
  function metaHTML(a) {
    var d = function (k, dflt) { var v = metaVal(k); return v === null ? dflt : v; }, locked = a.everPublished;
    var langs = P.I.languages().map(function (l) { return l.id; }).concat(["other"]);
    var dl = d("descLang", a.descLang);
    return '<form class="panel form" id="ed-meta" novalidate><h2>' + esc(t("ded.meta_title")) + "</h2>" +
      fld("ed-name", "dev.name", "text", d("name", a.name), 'maxlength="60"' + (locked ? " disabled" : "")) + (locked ? '<p class="hint">' + esc(t("ded.name_locked")) + "</p>" : "") +
      fld("ed-short", "dev.short_desc", "text", d("shortDesc", a.shortDesc), 'maxlength="80"') +
      '<div class="field"><label for="ed-desc">' + esc(t("dev.full_desc")) + '</label><textarea id="ed-desc" rows="6" maxlength="4000" aria-describedby="ed-desc-error">' + esc(d("description", a.description)) + '</textarea><p class="error" id="ed-desc-error" role="alert" hidden></p></div>' +
      '<div class="field"><label for="ed-lang">' + esc(t("dev.desc_lang")) + '</label><select id="ed-lang">' + P.I.languages().map(function (l) { return '<option value="' + l.id + '"' + (dl === l.id ? " selected" : "") + ">" + esc(l.name) + "</option>"; }).join("") + '<option value="other">' + esc(t("dev.lang_other")) + "</option></select></div>" +
      '<div class="field"><label for="ed-cat">' + esc(t("dev.category")) + '</label><select id="ed-cat">' + P.cats().map(function (c) { return '<option value="' + esc(c) + '"' + (d("category", a.category) === c ? " selected" : "") + ">" + esc(P.catLabel(c)) + "</option>"; }).join("") + "</select></div>" +
      fld("ed-tags", "ded.tags", "text", d("tags", a.tags.join(", ")), "") + '<p class="hint">' + esc(t("ded.tags_hint")) + "</p>" +
      '<div class="field"><label for="ed-feat">' + esc(t("ded.features")) + '</label><textarea id="ed-feat" rows="3" aria-describedby="ed-feat-error">' + esc(d("features", a.features.join("\n"))) + '</textarea><p class="hint">' + esc(t("ded.features_hint")) + '</p><p class="error" id="ed-feat-error" role="alert" hidden></p></div>' +
      '<button class="btn btn--primary" type="submit">' + esc(t("settings.save")) + "</button></form>";
  }
  function saveMeta() {
    var a = st.app, tags = $("#ed-tags").value.split(",").map(function (x) { return x.trim(); }).filter(Boolean), feats = $("#ed-feat").value.split("\n").map(function (x) { return x.trim(); }).filter(Boolean);
    ["ed-name", "ed-short", "ed-desc", "ed-tags", "ed-feat"].forEach(function (i) { ferr(i, null); });
    var bad = false;
    if (!a.everPublished && $("#ed-name").value.trim().length < 2) { ferr("ed-name", "validation.required"); bad = true; }
    if ($("#ed-short").value.length > 80) { ferr("ed-short", "validation.max_length"); bad = true; }
    if ($("#ed-desc").value.trim().length < 10) { ferr("ed-desc", "validation.required"); bad = true; }
    if (tags.length > 10 || tags.some(function (x) { return !/^[\p{L}\p{N}][\p{L}\p{N} -]{0,23}$/u.test(x); })) { ferr("ed-tags", "ded.err_tags"); bad = true; }
    if (feats.length > 10 || feats.some(function (x) { return x.length < 2 || x.length > 80; })) { ferr("ed-feat", "ded.err_features"); bad = true; }
    if (bad) { var f = $("#ed-meta [aria-invalid=true]"); if (f) f.focus(); return; }
    var body = { shortDesc: $("#ed-short").value.trim(), description: $("#ed-desc").value.trim(), descLang: $("#ed-lang").value, category: $("#ed-cat").value, tags: tags, features: feats };
    if (!a.everPublished) body.name = $("#ed-name").value.trim();
    var btn = $("#ed-meta button[type=submit]"); btn.disabled = true;
    api("PATCH", "/api/dev/apps/" + a.id, body).then(function (r) {
      btn.disabled = false;
      if (r.status === 200) { st.draft = null; notice(null); toast("ded.saved"); load(); return; }
      var f2 = (r.data && r.data.fields) || {};
      if (f2.name === "locked") { ferr("ed-name", "ded.name_locked"); return; }
      var map = { name: "ed-name", shortDesc: "ed-short", description: "ed-desc", tags: "ed-tags", features: "ed-feat" }, shown = false;
      Object.keys(f2).forEach(function (k) { if (map[k]) { ferr(map[k], k === "tags" ? "ded.err_tags" : k === "features" ? "ded.err_features" : "validation.required"); shown = true; } });
      if (!shown) fail(r);
    }).catch(function () { btn.disabled = false; toast("errors.network", null, "error"); });
  }

  /* ---------- media ---------- */
  function mediaHTML(a) {
    var m = a.media || { icon: null, screenshots: [] }, shots = m.screenshots;
    return '<section class="panel" id="ed-media"><h2>' + esc(t("ded.media_title")) + '</h2><p class="hint">' + esc(t("ded.media_hint")) + "</p>" +
      '<p class="error" id="ed-media-error" role="alert" ' + (st.mediaErr ? "" : "hidden") + ">" + (st.mediaErr ? esc(t(st.mediaErr)) : "") + "</p>" +
      "<h3>" + esc(t("ded.icon")) + '</h3><div class="media-grid">' +
      (m.icon ? '<figure class="media"><img src="' + esc(m.icon.url) + '" alt="' + esc(t("ded.icon_alt", { name: a.name })) + '" width="96" height="96"><figcaption>' + m.icon.width + "×" + m.icon.height + '</figcaption><button class="btn btn--ghost btn--small" type="button" data-ed="del-media" data-id="' + m.icon.id + '">' + esc(t("ded.remove")) + "</button></figure>" : '<p class="muted">' + esc(t("ded.no_icon")) + "</p>") +
      '</div><div class="field"><label class="btn btn--ghost btn--small" for="ed-icon-file">' + esc(t(m.icon ? "ded.replace_icon" : "ded.upload_icon")) + '</label><input class="file__input" id="ed-icon-file" type="file" accept="image/png,image/jpeg" data-ed-file="icon"></div>' +
      "<h3>" + esc(t("ded.screenshots")) + " (" + shots.length + "/8)</h3>" +
      '<ul class="media-grid" aria-label="' + esc(t("ded.screenshots")) + '">' + shots.map(function (s, i) {
        return '<li class="media"><img src="' + esc(s.url) + '" alt="' + esc(t("ded.shot_alt", { n: i + 1 })) + '" loading="lazy"><span class="media__n">' + (i + 1) + '</span><div class="row-actions">' +
          '<button class="btn btn--ghost btn--small" type="button" data-ed="shot-move" data-id="' + s.id + '" data-dir="-1"' + (i === 0 ? " disabled" : "") + ' aria-label="' + esc(t("ded.move_earlier", { n: i + 1 })) + '">←</button>' +
          '<button class="btn btn--ghost btn--small" type="button" data-ed="shot-move" data-id="' + s.id + '" data-dir="1"' + (i === shots.length - 1 ? " disabled" : "") + ' aria-label="' + esc(t("ded.move_later", { n: i + 1 })) + '">→</button>' +
          '<button class="btn btn--ghost btn--small" type="button" data-ed="del-media" data-id="' + s.id + '" aria-label="' + esc(t("ded.remove") + " " + (i + 1)) + '">' + esc(t("ded.remove")) + "</button></div></li>";
      }).join("") + '</ul><div class="field"><label class="btn btn--ghost btn--small" for="ed-shot-file">' + esc(t("ded.add_screenshot")) + '</label><input class="file__input" id="ed-shot-file" type="file" accept="image/png,image/jpeg" data-ed-file="screenshot"' + (shots.length >= 8 ? " disabled" : "") + "></div></section>";
  }
  function mediaErr(key) { st.mediaErr = key || ""; var e = $("#ed-media-error"); if (e) { e.hidden = !key; e.textContent = key ? t(key) : ""; } }
  function uploadMedia(kind, file) {
    mediaErr(null);
    fetch("/api/dev/apps/" + st.app.id + "/media?kind=" + kind, { method: "PUT", credentials: "same-origin", headers: { "X-Requested-With": "pitara", "Content-Type": "application/octet-stream" }, body: file })
      .then(function (u) { return u.json().catch(function () { return {}; }).then(function (d) { return { status: u.status, data: d }; }); })
      .then(function (r) {
        if (r.status === 201) { toast("ded.media_saved"); load(); return; }
        var k = failKey(r); st.showUnverified = false; mediaErr(k);
      }).catch(function () { toast("errors.network", null, "error"); });
  }

  /* ---------- releases ---------- */
  function versionsHTML(a) {
    var rows = a.versions.map(function (v) {
      var ed = EDITABLE.indexOf(v.stage) > -1, pre = ed || v.stage === "submitted" || v.stage === "under_review", acts = [];
      var lbl = function (k) { return esc(t(k)) + " ‑ " + esc(v.version); };
      if (ed) acts.push('<button class="btn btn--ghost btn--small" type="button" data-ed="v-edit" data-id="' + v.id + '" aria-label="' + esc(t("ded.edit") + " " + v.version) + '">' + esc(t("ded.edit")) + "</button>",
        '<button class="btn btn--ghost btn--small" type="button" data-ed="v-replace" data-id="' + v.id + '" aria-label="' + esc(t("ded.replace_file") + " " + v.version) + '">' + esc(t("ded.replace_file")) + "</button>",
        '<button class="btn btn--primary btn--small" type="button" data-ed="v-submit" data-id="' + v.id + '" aria-label="' + esc(t(v.stage === "draft" ? "ded.submit" : "ded.resubmit") + " " + v.version) + '">' + esc(t(v.stage === "draft" ? "ded.submit" : "ded.resubmit")) + "</button>",
        '<button class="btn btn--ghost btn--small" type="button" data-ed="v-delete" data-id="' + v.id + '" aria-label="' + esc(t("ded.delete") + " " + v.version) + '">' + esc(t("ded.delete")) + "</button>");
      if (v.stage === "submitted" || v.stage === "under_review") acts.push('<button class="btn btn--ghost btn--small" type="button" data-ed="v-withdraw" data-id="' + v.id + '" aria-label="' + esc(t("ded.withdraw") + " " + v.version) + '">' + esc(t("ded.withdraw")) + "</button>");
      if (v.stage === "approved") acts.push('<button class="btn btn--primary btn--small" type="button" data-ed="v-publish" data-id="' + v.id + '" aria-label="' + esc(t("ded.publish") + " " + v.version) + '">' + esc(t("ded.publish")) + "</button>");
      acts.push('<button class="btn btn--ghost btn--small" type="button" data-ed="v-hist" data-id="' + v.id + '" aria-expanded="' + (st.hist[v.id] !== undefined) + '" aria-label="' + esc(t("ded.feedback") + " " + v.version) + '">' + esc(t("ded.feedback")) + "</button>");
      var auto = pre ? '<label class="check"><input type="checkbox" data-ed="v-auto" data-id="' + v.id + '"' + (v.autoPublish ? " checked" : "") + '><span>' + esc(t("ded.auto_publish")) + "</span></label>" : "";
      var h = st.hist[v.id], extra = "";
      if (st.edit === v.id) extra += '<tr><td colspan="5">' + editHTML(v) + "</td></tr>";
      if (h !== undefined) extra += '<tr><td colspan="5">' + histHTML(h) + "</td></tr>";
      return "<tr><td>" + esc(v.version) + (v.versionCode ? ' <span class="muted">(' + v.versionCode + ")</span>" : "") + "</td><td>" + stageBadge(v.stage) + "</td><td>" + esc(fmtSize(v.size)) + " · " + v.downloads + "↓</td><td>" + auto + '</td><td><div class="row-actions">' + acts.join("") + "</div></td></tr>" + extra;
    }).join("");
    return '<section class="panel" id="ed-versions"><h2>' + esc(t("ded.versions_title")) + '</h2><input class="file__input" id="ed-replace-file" type="file" tabindex="-1" aria-hidden="true">' +
      (a.versions.length ? '<div class="table-wrap"><table class="table table--wide"><thead><tr><th scope="col">' + esc(t("ded.col_version")) + '</th><th scope="col">' + esc(t("ded.col_stage")) + '</th><th scope="col">' + esc(t("ded.col_size")) + '</th><th scope="col">' + esc(t("ded.auto_publish")) + '</th><th scope="col">' + esc(t("ded.col_actions")) + "</th></tr></thead><tbody>" + rows + "</tbody></table></div>" : '<p class="muted">' + esc(t("ded.no_versions")) + "</p>") +
      '<p class="hint">' + esc(t("ded.new_version_hint")) + ' <a class="link" href="#/developer">' + esc(t("ded.new_version_link")) + "</a></p></section>";
  }
  function editHTML(v) {
    var android = v.platform === "android";
    return '<form class="form" id="ed-vform" data-id="' + v.id + '" novalidate>' + fld("ev-version", "dev.version", "text", v.version, 'maxlength="32"') +
      (android ? fld("ev-code", "dev.version_code", "number", v.versionCode, 'min="1" step="1"') + fld("ev-sdk", "dev.min_sdk", "number", v.minSdk, 'min="1" max="40" step="1"') +
        '<fieldset class="fieldset"><legend>' + esc(t("dev.abis")) + "</legend>" + ABIS.map(function (x) { return '<label class="check"><input type="checkbox" name="ev-abi" value="' + x + '"' + (v.abis.indexOf(x) > -1 ? " checked" : "") + "><span>" + x + "</span></label>"; }).join("") + '<p class="error" id="ev-abi-error" role="alert" hidden></p></fieldset>' : "") +
      '<div class="field"><label for="ev-notes">' + esc(t("dev.release_notes")) + '</label><textarea id="ev-notes" rows="3" maxlength="1000">' + esc(v.changelog) + "</textarea></div>" +
      '<div class="row-actions"><button class="btn btn--primary btn--small" type="submit">' + esc(t("settings.save")) + '</button><button class="btn btn--ghost btn--small" type="button" data-ed="v-edit-cancel">' + esc(t("ui.cancel")) + "</button></div></form>";
  }
  function histHTML(h) {
    if (h === "loading") return '<p class="muted">' + esc(t("ded.loading")) + "</p>";
    if (h === "error") return '<p class="error">' + esc(t("auth.server_error")) + "</p>";
    return "<h3>" + esc(t("ded.feedback")) + "</h3>" + (h.length ? '<ol class="feedback">' + h.map(function (e) {
      return "<li><strong>" + esc(t("ded.ev_" + e.action)) + '</strong> <span class="muted">' + esc(P.I.formatDate((e.at || "").slice(0, 10))) + "</span>" + (e.note ? "<p>" + esc(e.note) + "</p>" : "") + "</li>";
    }).join("") + "</ol>" : '<p class="muted">' + esc(t("ded.no_feedback")) + "</p>");
  }
  function ver(id) { var a = st.app; for (var i = 0; i < a.versions.length; i++) if (String(a.versions[i].id) === String(id)) return a.versions[i]; return null; }

  function saveVersion(form) {
    var v = ver(form.getAttribute("data-id")), body = { version: $("#ev-version").value.trim(), changelog: $("#ev-notes").value.trim() }, bad = false;
    ["ev-version", "ev-code", "ev-sdk"].forEach(function (i) { ferr(i, null); });
    if (!/^[0-9A-Za-z][0-9A-Za-z.+-]{0,31}$/.test(body.version)) { ferr("ev-version", "dev.err_version"); bad = true; }
    if (v.platform === "android") {
      body.versionCode = Number($("#ev-code").value); body.minSdk = Number($("#ev-sdk").value);
      body.abis = Array.prototype.map.call(form.querySelectorAll("input[name=ev-abi]:checked"), function (c) { return c.value; });
      if (!Number.isInteger(body.versionCode) || body.versionCode < 1) { ferr("ev-code", "dev.err_vcode"); bad = true; }
      if (!Number.isInteger(body.minSdk) || body.minSdk < 1 || body.minSdk > 40) { ferr("ev-sdk", "dev.err_vcode"); bad = true; }
      var ae = $("#ev-abi-error"); ae.hidden = !!body.abis.length; ae.textContent = body.abis.length ? "" : t("dev.err_abi"); if (!body.abis.length) bad = true;
    }
    if (bad) { var f = form.querySelector("[aria-invalid=true]"); if (f) f.focus(); return; }
    api("PATCH", "/api/dev/versions/" + v.id, body).then(function (r) {
      if (r.status === 200) { st.edit = null; notice(null); toast("ded.saved"); load(); } else if (r.status === 409 && r.data && r.data.fields && r.data.fields.versionCode) ferr("ev-code", "dev.code_taken");
      else if (r.status === 409 && r.data && r.data.fields && r.data.fields.version) ferr("ev-version", "dev.version_taken");
      else if (r.data && r.data.fields && r.data.fields.abis === "mismatch") { var e2 = $("#ev-abi-error"); e2.hidden = false; e2.textContent = t("dev.err_abi_mismatch"); }
      else fail(r);
    }).catch(function () { toast("errors.network", null, "error"); });
  }
  function act(method, url, okKey, after) {
    return api(method, url).then(function (r) { if (r.status === 200) { notice(null); if (okKey) toast(okKey); (after || load)(); } else fail(r); }).catch(function () { toast("errors.network", null, "error"); });
  }
  function loadHist(id) {
    st.hist[id] = "loading"; draw();
    api("GET", "/api/dev/versions/" + id + "/history").then(function (r) { st.hist[id] = r.status === 200 ? r.data.feedback : "error"; draw(); }).catch(function () { st.hist[id] = "error"; draw(); });
  }

  /* ---------- events ---------- */
  function onClick(e) {
    var b = e.target.closest("[data-ed]"); if (!b || b.tagName === "INPUT") return;
    var a = b.getAttribute("data-ed"), id = b.getAttribute("data-id");
    if (a === "reload") load();
    else if (a === "v-edit") { st.edit = Number(id); draw(); var f = $("#ev-version"); if (f) f.focus(); }
    else if (a === "v-edit-cancel") { st.edit = null; draw(); }
    else if (a === "v-submit") act("POST", "/api/dev/versions/" + id + "/submit", "ded.submitted");
    else if (a === "v-withdraw") act("POST", "/api/dev/versions/" + id + "/withdraw", "ded.withdrawn");
    else if (a === "v-publish") act("POST", "/api/dev/versions/" + id + "/publish", "ded.published");
    else if (a === "v-delete") U.ask({ title: "ded.delete_title", text: t("ded.delete_text", { version: ver(id).version }), confirm: "ded.delete", danger: true,
      run: function () { return api("DELETE", "/api/dev/versions/" + id).then(function (r) { return r.status === 200 ? { ok: true } : { ok: false, error: failKey(r) }; }); } }).then(function (ok) { if (ok) { toast("ded.deleted"); load(); } });
    else if (a === "v-replace") { var inp = $("#ed-replace-file"); inp.setAttribute("data-id", id); inp.value = ""; inp.click(); }
    else if (a === "v-hist") { if (st.hist[id] !== undefined) { delete st.hist[id]; draw(); } else loadHist(id); }
    else if (a === "del-media") U.ask({ title: "ded.remove_title", text: t("ded.remove_text"), confirm: "ded.remove", danger: true,
      run: function () { return api("DELETE", "/api/dev/media/" + id).then(function (r) { return r.status === 200 ? { ok: true } : { ok: false, error: failKey(r) }; }); } }).then(function (ok) { if (ok) { mediaErr(null); load(); } });
    else if (a === "shot-move") {
      var ids = st.app.media.screenshots.map(function (s) { return s.id; }), i = ids.indexOf(Number(id)), j = i + Number(b.getAttribute("data-dir"));
      if (i < 0 || j < 0 || j >= ids.length) return;
      ids.splice(j, 0, ids.splice(i, 1)[0]);
      api("PUT", "/api/dev/apps/" + st.app.id + "/media/order", { ids: ids }).then(function (r) { if (r.status === 200) load(); else fail(r); });
    }
  }
  function onChange(e) {
    var el = e.target;
    if (el.id === "ed-replace-file" && el.files && el.files[0]) {
      var f = el.files[0], id = el.getAttribute("data-id");
      fetch("/api/dev/versions/" + id + "/file?file=" + encodeURIComponent(f.name), { method: "PUT", credentials: "same-origin", headers: { "X-Requested-With": "pitara", "Content-Type": "application/octet-stream" }, body: f })
        .then(function (u) { return u.json().catch(function () { return {}; }).then(function (d) { return { status: u.status, data: d }; }); })
        .then(function (r) { if (r.status === 200) { notice(null); toast("ded.file_replaced"); load(); } else fail(r); }).catch(function () { toast("errors.network", null, "error"); });
    } else if (el.getAttribute("data-ed-file") && el.files && el.files[0]) uploadMedia(el.getAttribute("data-ed-file"), el.files[0]);
    else if (el.getAttribute("data-ed") === "v-auto") {
      var want = el.checked;
      api("PATCH", "/api/dev/versions/" + el.getAttribute("data-id"), { autoPublish: want }).then(function (r) { if (r.status === 200) toast("ded.saved"); else { el.checked = !want; fail(r); } }).catch(function () { el.checked = !want; toast("errors.network", null, "error"); });
    }
  }
  function onSubmit(e) {
    if (e.target.id === "ed-meta") { e.preventDefault(); saveMeta(); }
    else if (e.target.id === "ed-vform") { e.preventDefault(); saveVersion(e.target); }
  }

  var prev = window.PITARA_HOOK;
  window.PITARA_HOOK = function (view, arg, query) {
    if (prev) prev(view, arg, query);
    if (view !== "dev-app") { if (st.id) { st.id = null; st.app = null; st.draft = null; st.hist = {}; st.edit = null; st.notice = ""; } return; }
    root = $("#dev-editor");
    if (!root) return;
    if (!root.getAttribute("data-bound")) { root.setAttribute("data-bound", "1"); root.addEventListener("click", onClick); root.addEventListener("change", onChange); root.addEventListener("submit", onSubmit); }
    if (st.id !== arg) { st.id = arg; st.app = null; st.draft = null; st.hist = {}; st.edit = null; st.notice = ""; st.mediaErr = ""; if (gate()) draw(); else load(); }
    else if (st.app === null && !st.loading && !gate()) load();
    else draw();
  };
})();
