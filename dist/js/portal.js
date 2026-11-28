/*
 * Pitara account screens: forgot/reset password, e-mail verification + change, account security,
 * public-profile privacy, notification preferences, developer verification request.
 * Everything here talks to the real backend; nothing is simulated.
 */
(function () {
  "use strict";
  var P = window.PITARA;
  if (!P) return;
  var t = P.t, esc = P.esc, api = P.api, toast = P.toast, I = P.I;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var cfg = { emailEnabled: null };
  var done = {};            // tokens already used by this page (hook can re-run)

  var ERRS = ["wrong_password", "rate_limited", "taken", "invalid_token", "same_as_current", "email_taken", "already_verified", "pending_exists", "forbidden"];
  function errToast(r) {
    var d = r.data || {}, code = d.error === "validation" && d.fields ? d.fields[Object.keys(d.fields)[0]] : d.error;
    if (r.status === 429) code = "rate_limited";
    toast(ERRS.indexOf(code) > -1 ? "acct.err_" + code : "auth.server_error", null, "error");
  }
  function loadCfg() { return api("GET", "/api/config").then(function (r) { if (r.status === 200) cfg = r.data; }).catch(function () {}); }
  function emailNote() { return cfg.emailEnabled === false ? '<p class="note" role="note">' + esc(t("acct.email_off_note")) + "</p>" : ""; }
  function lock(btn, on) { if (btn) btn.disabled = !!on; }
  function showErr(id, key) { var e = document.getElementById(id); if (!e) return; e.hidden = !key; e.textContent = key ? t(key) : ""; }

  /* ---------- verify-email banner ---------- */
  function renderBanner() {
    var b = $("#verify-banner"), u = P.session.user;
    if (!u || u.emailVerified || !P.isLive()) { b.hidden = true; return; }
    b.hidden = false;
    b.innerHTML = "<span>" + esc(t(cfg.emailEnabled === false ? "acct.banner_nomail" : "acct.banner_verify", { email: u.email })) + '</span> <button class="link" type="button" data-p-act="resend">' + esc(t("acct.resend")) + "</button>";
  }

  /* ---------- forgot / reset ---------- */
  function bindAuth() {
    $("#forgot-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var em = $("#forgot-email"), v = em.value.trim(), btn = $("button", e.target);
      showErr("forgot-email-error", null);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { showErr("forgot-email-error", v ? "validation.email" : "validation.required"); em.focus(); return; }
      lock(btn, true);
      api("POST", "/api/auth/forgot", { email: v }).then(function (r) {
        lock(btn, false);
        if (r.status !== 200) return errToast(r);
        var n = $("#forgot-done"); n.hidden = false;
        n.textContent = t("acct.forgot_sent") + (cfg.emailEnabled === false ? " " + t("acct.email_off_note") : "");
      }).catch(function () { lock(btn, false); toast("errors.network", null, "error"); });
    });
    $("#reset-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var pw = $("#reset-password"), cf = $("#reset-confirm"), btn = $("button", e.target), token = (new URLSearchParams(location.hash.split("?")[1] || "")).get("token") || "";
      showErr("reset-password-error", null); showErr("reset-confirm-error", null);
      if (pw.value.length < 8) { showErr("reset-password-error", "validation.password_short"); pw.focus(); return; }
      if (cf.value !== pw.value) { showErr("reset-confirm-error", "validation.password_mismatch"); cf.focus(); return; }
      if (!token) { toast("acct.err_invalid_token", null, "error"); return; }
      lock(btn, true);
      api("POST", "/api/auth/reset", { token: token, password: pw.value }).then(function (r) {
        lock(btn, false);
        if (r.status === 200) { e.target.reset(); toast("acct.reset_done"); location.hash = "#/login"; } else errToast(r);
      }).catch(function () { lock(btn, false); toast("errors.network", null, "error"); });
    });
  }

  /* ---------- verify / confirm-email landing pages ---------- */
  function tokenPage(root, path, token, okKey, p) {
    var el = $(root);
    if (!token) { el.innerHTML = "<h1 tabindex=\"-1\">" + esc(t("acct.token_missing")) + "</h1>"; return; }
    if (done[path + token]) return;
    done[path + token] = true;
    el.innerHTML = "<h1 tabindex=\"-1\">" + esc(t("acct.working")) + "</h1>";
    api("POST", path, { token: token }).then(function (r) {
      el.innerHTML = r.status === 200
        ? "<h1 tabindex=\"-1\">" + esc(t(okKey)) + '</h1><p><a class="btn btn--primary" href="#/home">' + esc(t("acct.go_home")) + "</a></p>"
        : "<h1 tabindex=\"-1\">" + esc(t(r.data && r.data.error === "email_taken" ? "acct.err_email_taken" : "acct.err_invalid_token")) + '</h1><p class="muted">' + esc(t("acct.token_hint")) + "</p>";
      if (r.status === 200) P.refreshSession();
    }).catch(function () { el.innerHTML = "<h1>" + esc(t("errors.network")) + "</h1>"; done[path + token] = false; });
  }

  /* ---------- settings: account, privacy, notifications, developer verification ---------- */
  function box(id, html) { var el = document.getElementById(id); if (el) el.innerHTML = html; }
  function field(id, label, type, extra) { return '<div class="field"><label for="' + id + '">' + esc(t(label)) + '</label><input id="' + id + '" type="' + type + '" ' + (extra || "") + "></div>"; }
  function check(id, label, on, dis) { return '<label class="check"><input type="checkbox" id="' + id + '"' + (on ? " checked" : "") + (dis ? " disabled" : "") + "><span>" + esc(t(label)) + "</span></label>"; }

  function renderSettingsExtra() {
    var root = $("#settings-extra"), u = P.session.user;
    if (!root) return;
    if (!u || !P.isLive()) { root.innerHTML = '<p class="note">' + esc(t("acct.login_for_more")) + ' <a class="link" href="#/login">' + esc(t("auth.login_btn")) + "</a></p>"; return; }
    root.innerHTML = '<section class="panel" id="sx-account"></section><section class="panel" id="sx-profile"></section><section class="panel" id="sx-notif"></section>' +
      ((u.role === "developer" || u.role === "admin") ? '<section class="panel" id="sx-dev"></section>' : "");
    Array.prototype.forEach.call(root.querySelectorAll(".panel"), function (el) { el.classList.add("in"); });   // injected after the scroll-reveal pass
    renderAccount(); loadProfile(); loadPrefs(); if ($("#sx-dev")) loadVerification();
  }
  function renderAccount() {
    var u = P.session.user;
    box("sx-account", "<h2>" + esc(t("acct.account_title")) + "</h2>" +
      "<p>" + esc(t("acct.email_label")) + ": <strong>" + esc(u.email) + '</strong> <span class="status status--' + (u.emailVerified ? "live" : "review") + '">' + esc(t(u.emailVerified ? "acct.verified" : "acct.unverified")) + "</span></p>" +
      (u.emailVerified ? "" : '<p><button class="btn btn--ghost btn--small" type="button" data-p-act="resend">' + esc(t("acct.resend")) + "</button></p>") + emailNote() +
      '<form class="form" id="f-email" novalidate><h3>' + esc(t("acct.change_email")) + "</h3>" + field("fe-new", "acct.new_email", "email", 'autocomplete="email"') + field("fe-pw", "acct.current_password", "password", 'autocomplete="current-password"') +
      '<button class="btn btn--primary btn--small" type="submit">' + esc(t("acct.change_email_btn")) + "</button></form>" +
      '<form class="form" id="f-pass" novalidate><h3>' + esc(t("acct.change_password")) + "</h3>" + field("fp-cur", "acct.current_password", "password", 'autocomplete="current-password"') + field("fp-new", "acct.new_password", "password", 'autocomplete="new-password"') + field("fp-cf", "auth.confirm_password", "password", 'autocomplete="new-password"') +
      '<p class="hint">' + esc(t("acct.password_hint")) + '</p><button class="btn btn--primary btn--small" type="submit">' + esc(t("acct.change_password_btn")) + "</button></form>" +
      '<p><button class="btn btn--ghost btn--small" type="button" data-p-act="revoke">' + esc(t("acct.revoke")) + '</button></p><p class="hint">' + esc(t("acct.revoke_hint")) + "</p>");
  }
  var SHOW = ["bio", "reviews", "collections", "apps", "joined"];
  function loadProfile() {
    api("GET", "/api/me/profile").then(function (r) {
      if (r.status !== 200) return;
      var p = r.data.profile;
      box("sx-profile", "<h2>" + esc(t("acct.profile_title")) + '</h2><p class="hint">' + esc(t("acct.profile_hint")) + '</p><form class="form" id="f-profile" novalidate>' +
        field("fpr-handle", "acct.handle", "text", 'maxlength="24" autocapitalize="none" value="' + esc(p.handle || "") + '"') + field("fpr-name", "acct.public_name", "text", 'maxlength="60" value="' + esc(p.displayName) + '"') +
        '<div class="field"><label for="fpr-bio">' + esc(t("acct.bio")) + '</label><textarea id="fpr-bio" rows="3" maxlength="300">' + esc(p.bio) + "</textarea></div>" +
        check("fpr-public", "acct.profile_public", p.isPublic) + "<fieldset class=\"fieldset\"><legend>" + esc(t("acct.show_legend")) + "</legend>" +
        SHOW.map(function (s) { return check("fpr-show-" + s, "acct.show_" + s, p.show[s]); }).join("") + "</fieldset>" +
        '<p class="error" id="fpr-error" role="alert" hidden></p><button class="btn btn--primary btn--small" type="submit">' + esc(t("settings.save")) + "</button></form>");
    }).catch(function () {});
  }
  var PREF_CATS = ["submissions", "wishlist", "verification", "community"];
  function loadPrefs() {
    api("GET", "/api/me/notification-prefs").then(function (r) {
      if (r.status !== 200) return;
      box("sx-notif", "<h2>" + esc(t("acct.prefs_title")) + "</h2>" + (r.data.emailEnabled ? "" : emailNote()) +
        '<form id="f-prefs"><div class="table-wrap"><table class="table"><thead><tr><th scope="col">' + esc(t("acct.pref_kind")) + '</th><th scope="col">' + esc(t("acct.pref_inapp")) + '</th><th scope="col">' + esc(t("acct.pref_email")) + "</th></tr></thead><tbody>" +
        r.data.prefs.map(function (p) { return "<tr><td>" + esc(t("acct.pref_" + p.category)) + '</td><td><input type="checkbox" data-cat="' + p.category + '" data-f="inApp"' + (p.inApp ? " checked" : "") + ' aria-label="' + esc(t("acct.pref_inapp") + " — " + t("acct.pref_" + p.category)) + '"></td><td><input type="checkbox" data-cat="' + p.category + '" data-f="email"' + (p.email ? " checked" : "") + ' aria-label="' + esc(t("acct.pref_email") + " — " + t("acct.pref_" + p.category)) + '"></td></tr>'; }).join("") +
        "<tr><td>" + esc(t("acct.pref_security")) + '</td><td><input type="checkbox" checked disabled></td><td><input type="checkbox" checked disabled></td></tr></tbody></table></div><p class="hint">' + esc(t("acct.pref_security_hint")) + '</p><button class="btn btn--primary btn--small" type="submit">' + esc(t("settings.save")) + "</button></form>");
    }).catch(function () {});
  }
  function loadVerification() {
    api("GET", "/api/dev/verification").then(function (r) {
      if (r.status !== 200) return;
      var l = r.data.latest, h = "<h2>" + esc(t("acct.ver_title")) + '</h2><p class="hint">' + esc(t("acct.ver_hint")) + "</p>";
      if (r.data.verified) h += '<p><span class="status status--live">' + esc(t("acct.ver_done")) + "</span></p>";
      else if (l && l.status === "pending") h += '<p><span class="status status--review">' + esc(t("acct.ver_pending")) + "</span></p><p>" + esc(t("acct.ver_proof")) + ' <code>' + esc(l.proofCode) + "</code></p><p class=\"hint\">" + esc(t("acct.ver_proof_hint")) + "</p>";
      else {
        if (l && l.status === "rejected") h += '<p><span class="status status--rejected">' + esc(t("acct.ver_rejected")) + "</span> " + esc(l.decisionNote || "") + "</p>";
        h += '<form class="form" id="f-ver" novalidate><div class="field"><label for="fv-kind">' + esc(t("acct.ver_kind")) + '</label><select id="fv-kind"><option value="individual">' + esc(t("acct.ver_individual")) + '</option><option value="organization">' + esc(t("acct.ver_org")) + "</option></select></div>" +
          field("fv-name", "acct.ver_legal", "text", 'maxlength="100"') + field("fv-site", "acct.ver_site", "url", 'placeholder="https://"') +
          '<div class="field"><label for="fv-ev">' + esc(t("acct.ver_evidence")) + '</label><textarea id="fv-ev" rows="4" maxlength="2000"></textarea><p class="hint">' + esc(t("acct.ver_evidence_hint")) + '</p></div><p class="error" id="fv-error" role="alert" hidden></p><button class="btn btn--primary btn--small" type="submit">' + esc(t("acct.ver_send")) + "</button></form>";
      }
      box("sx-dev", h);
    }).catch(function () {});
  }

  function bindSettings() {
    var root = $("#settings-extra");
    root.addEventListener("submit", function (e) {
      e.preventDefault();
      var f = e.target, btn = $("button[type=submit]", f), v = function (id) { return document.getElementById(id); };
      if (f.id === "f-email") {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v("fe-new").value.trim()) || !v("fe-pw").value) { toast("validation.required", null, "error"); return; }
        lock(btn, true);
        api("POST", "/api/me/email", { newEmail: v("fe-new").value.trim(), password: v("fe-pw").value }).then(function (r) { lock(btn, false); if (r.status === 200) { f.reset(); toast("acct.email_change_sent"); } else errToast(r); }).catch(function () { lock(btn, false); toast("errors.network", null, "error"); });
      } else if (f.id === "f-pass") {
        if (v("fp-new").value.length < 8) { toast("validation.password_short", null, "error"); return; }
        if (v("fp-new").value !== v("fp-cf").value) { toast("validation.password_mismatch", null, "error"); return; }
        lock(btn, true);
        api("POST", "/api/me/password", { currentPassword: v("fp-cur").value, newPassword: v("fp-new").value }).then(function (r) { lock(btn, false); if (r.status === 200) { f.reset(); toast("acct.password_changed"); } else errToast(r); }).catch(function () { lock(btn, false); toast("errors.network", null, "error"); });
      } else if (f.id === "f-profile") {
        var show = {}; SHOW.forEach(function (s) { show[s] = v("fpr-show-" + s).checked; });
        var handle = v("fpr-handle").value.trim().toLowerCase(), pub = v("fpr-public").checked;
        showErr("fpr-error", null);
        if (pub && !handle) { showErr("fpr-error", "acct.err_handle_needed"); return; }
        if (handle && !/^[a-z0-9_]{3,24}$/.test(handle)) { showErr("fpr-error", "acct.err_handle"); return; }
        lock(btn, true);
        api("PUT", "/api/me/profile", { handle: handle || null, displayName: v("fpr-name").value.trim(), bio: v("fpr-bio").value.trim(), isPublic: pub, show: show }).then(function (r) {
          lock(btn, false);
          if (r.status === 200) toast("acct.profile_saved");
          else if (r.status === 409) showErr("fpr-error", "acct.err_taken");
          else errToast(r);
        }).catch(function () { lock(btn, false); toast("errors.network", null, "error"); });
      } else if (f.id === "f-prefs") {
        var prefs = {};
        f.querySelectorAll("input[data-cat]").forEach(function (c) { (prefs[c.getAttribute("data-cat")] = prefs[c.getAttribute("data-cat")] || {})[c.getAttribute("data-f")] = c.checked; });
        lock(btn, true);
        api("PUT", "/api/me/notification-prefs", { prefs: prefs }).then(function (r) { lock(btn, false); if (r.status === 200) toast("settings.saved"); else errToast(r); }).catch(function () { lock(btn, false); toast("errors.network", null, "error"); });
      } else if (f.id === "f-ver") {
        showErr("fv-error", null);
        lock(btn, true);
        api("POST", "/api/dev/verification", { kind: v("fv-kind").value, legalName: v("fv-name").value.trim(), website: v("fv-site").value.trim(), evidence: v("fv-ev").value.trim() }).then(function (r) {
          lock(btn, false);
          if (r.status === 201) { toast("acct.ver_sent"); loadVerification(); }
          else if (r.status === 400) showErr("fv-error", "acct.err_ver_invalid");
          else errToast(r);
        }).catch(function () { lock(btn, false); toast("errors.network", null, "error"); });
      }
    });
  }

  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-p-act]");
    if (!b) return;
    var act = b.getAttribute("data-p-act");
    if (act === "resend") api("POST", "/api/me/verify/resend", {}).then(function (r) { if (r.status === 200) toast(r.data.alreadyVerified ? "acct.already_verified" : cfg.emailEnabled === false ? "acct.resend_nomail" : "acct.resend_sent", null, "info"); else errToast(r); }).catch(function () { toast("errors.network", null, "error"); });
    if (act === "revoke") api("POST", "/api/me/sessions/revoke-others", {}).then(function (r) { if (r.status === 200) toast("acct.revoked", { count: r.data.revoked }); else errToast(r); }).catch(function () { toast("errors.network", null, "error"); });
  });

  var lastSettingsUser = null;
  window.PITARA_HOOK = function (view, arg, query) {
    renderBanner();
    if (view === "verify") tokenPage("#verify-root", "/api/auth/verify", query && query.get("token"), "acct.verify_ok");
    else if (view === "confirm-email") tokenPage("#confirm-root", "/api/auth/confirm-email", query && query.get("token"), "acct.confirm_ok");
    else if (view === "settings") {
      var key = P.session.user ? P.session.user.id + "|" + P.session.user.emailVerified + "|" + I.getLanguage() : "";
      if (key !== lastSettingsUser || !$("#settings-extra").children.length) { lastSettingsUser = key; renderSettingsExtra(); }
    } else lastSettingsUser = null;
  };

  loadCfg().then(function () { bindAuth(); bindSettings(); renderBanner(); });
})();
