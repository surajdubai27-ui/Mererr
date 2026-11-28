/*
 * Pitara admin / moderator panel  (#/admin)
 * Accessible tabs. Moderators: Queue + Reports. Admins: everything.
 * Every action calls the real /api/admin/* routes; the server enforces permissions, the UI only mirrors them.
 * All dialogs use PITARA_UI.ask (no window.prompt / confirm).
 */
(function () {
  "use strict";
  var P = window.PITARA, U = window.PITARA_UI;
  if (!P || !U) return;
  var t = P.t, esc = P.esc, api = P.api, toast = P.toast;
  var $ = function (s, r) { return (r || document).querySelector(s); };

  var STAFF_TABS = ["queue", "reports"];
  var ALL_TABS = ["queue", "reports", "users", "apps", "developers", "categories", "audit"];
  var ROLES = ["user", "developer", "moderator", "admin"];
  var PAGE = 25;
  var KNOWN = ["last_admin", "self_suspend", "in_use", "builtin", "last_category", "already_decided", "already_removed", "not_published", "already_claimed", "not_reviewable", "not_claimed", "already_reviewed", "not_found", "not_approved", "email_unverified", "app_suspended"];
  var REPORT_REASONS = ["malware", "copyright", "impersonation", "broken", "misleading", "other"];
  var REVIEW_REASONS = ["spam", "abuse", "offtopic", "other"];
  var EVENTS = ["submitted", "withdrawn", "claimed", "released", "changes_requested", "approved", "rejected", "published", "unpublished", "note"];

  var root, st = fresh();
  function fresh() {
    return { active: false, uid: null, tab: "queue", data: {}, loading: false, err: null, stats: null, detail: null,
      users: { q: "", role: "", status: "", offset: 0 }, apps: { q: "", status: "" }, audit: { q: "" }, vstatus: "pending", refocus: null };
  }

  /* ---------- small helpers ---------- */
  function role() { var u = P.session.user; return u ? u.role : null; }
  function isAdmin() { return role() === "admin"; }
  function tabs() { return isAdmin() ? ALL_TABS : STAFF_TABS; }
  function gate() {
    var u = P.session.user;
    if (!u) return "admin.login_needed";
    if (u.role !== "admin" && u.role !== "moderator") return "admin.forbidden";
    if (!P.isLive()) return "ded.needs_server";
    return null;
  }
  function date(s) { return P.I.formatDate((s || "").slice(0, 10)); }
  function stamp(s) { return (s || "").replace("T", " ").slice(0, 16); }
  function short(s, n) { s = String(s == null ? "" : s); return s.length > n ? s.slice(0, n - 1) + "…" : s; }
  function stageBadge(s) { return '<span class="status stage stage--' + esc(s) + '">' + esc(t("ded.stage_" + s)) + "</span>"; }
  function reasonLabel(prefix, list, r) { return list.indexOf(r) > -1 ? t(prefix + r) : r; }
  function errKey(r) {
    var d = r.data || {}, f = d.fields || {}, code = d.error;
    if (r.status === 429) return "auth.rate_limited";
    if (r.status === 401) return "admin.login_needed";
    if (r.status === 403 && code === "assigned_to_other") return "adm.err_assigned_to_other";
    if (r.status === 403 && KNOWN.indexOf(code) > -1 && code !== "not_found") return "adm.err_" + code;
    if (r.status === 403) return "admin.forbidden";
    if (code === "validation") {
      if (f.slug === "taken") return "adm.err_slug_taken";
      if (f.slug === "invalid") return "adm.err_slug_invalid";
      if (f.reason === "required" || f.note === "required") return "adm.err_note_required";
      return "adm.err_validation";
    }
    if (KNOWN.indexOf(code) > -1) return "adm.err_" + code;
    return "auth.server_error";
  }
  function call(method, url, body) {
    return api(method, url, body).then(function (r) {
      return r.status >= 200 && r.status < 300 ? { ok: true, data: r.data } : { ok: false, error: errKey(r) };
    }).catch(function () { return { ok: false, error: "errors.network" }; });
  }
  function failToast(res) { toast(res.error, null, "error"); }
  function btn(act, id, labelKey, target, cls, extra) {
    return '<button class="btn ' + (cls || "btn--ghost") + ' btn--small" type="button" data-adm="' + act + '" data-id="' + esc(id) + '"' + (extra || "") +
      ' aria-label="' + esc(t(labelKey) + (target ? " — " + target : "")) + '">' + esc(t(labelKey)) + "</button>";
  }
  function table(cols, rows) {
    return '<div class="table-wrap"><table class="table table--wide"><thead><tr>' + cols.map(function (c) { return '<th scope="col">' + esc(t(c)) + "</th>"; }).join("") +
      "</tr></thead><tbody>" + rows.join("") + "</tbody></table></div>";
  }
  function empty(key) { return '<p class="muted" role="status">' + esc(t(key)) + "</p>"; }
  function statusText(s) { return esc(t("adm.st_" + s)); }
  function remember(b) { st.refocus = { act: b.getAttribute("data-adm"), id: b.getAttribute("data-id") }; }

  /* ---------- data loading ---------- */
  function loadStats() {
    return api("GET", "/api/admin/analytics").then(function (r) { if (r.status === 200) { st.stats = r.data; } }).catch(function () {});
  }
  function fetchTab(tab) {
    var u = st.users, q;
    if (tab === "queue") return Promise.all([api("GET", "/api/admin/submissions"), api("GET", "/api/admin/studio")]).then(function (rs) {
      if (rs[0].status !== 200) throw rs[0];
      st.data.queue = { subs: rs[0].data.submissions || [], studio: rs[1].status === 200 ? rs[1].data.videos || [] : [] };
    });
    if (tab === "reports") return Promise.all([api("GET", "/api/admin/reports"), api("GET", "/api/admin/review-reports")]).then(function (rs) {
      if (rs[0].status !== 200) throw rs[0];
      if (rs[1].status !== 200) throw rs[1];
      st.data.reports = { app: rs[0].data.reports || [], review: rs[1].data.reports || [] };
    });
    if (tab === "users") {
      q = "?limit=" + PAGE + "&offset=" + u.offset + (u.q ? "&q=" + encodeURIComponent(u.q) : "") + (u.role ? "&role=" + u.role : "") + (u.status ? "&status=" + u.status : "");
      return api("GET", "/api/admin/users" + q).then(function (r) { if (r.status !== 200) throw r; st.data.users = r.data; });
    }
    if (tab === "apps") {
      q = "?limit=100" + (st.apps.q ? "&q=" + encodeURIComponent(st.apps.q) : "") + (st.apps.status ? "&status=" + st.apps.status : "");
      return api("GET", "/api/admin/apps" + q).then(function (r) { if (r.status !== 200) throw r; st.data.apps = r.data; });
    }
    if (tab === "developers") return api("GET", "/api/admin/verifications" + (st.vstatus ? "?status=" + st.vstatus : "")).then(function (r) { if (r.status !== 200) throw r; st.data.developers = r.data.verifications || []; });
    if (tab === "categories") return api("GET", "/api/admin/categories").then(function (r) { if (r.status !== 200) throw r; st.data.categories = r.data.categories || []; });
    if (tab === "audit") {
      q = "?limit=50" + (st.audit.q ? "&q=" + encodeURIComponent(st.audit.q) : "");
      return api("GET", "/api/admin/audit" + q).then(function (r) { if (r.status !== 200) throw r; st.data.audit = { logs: r.data.logs || [], hasMore: !!r.data.hasMore }; });
    }
    return Promise.resolve();
  }
  function load(tab, quiet) {
    tab = tab || st.tab;
    if (!quiet) { st.loading = true; st.err = null; draw(); }
    return fetchTab(tab).then(function () { st.loading = false; st.err = null; draw(); })
      .catch(function (r) { st.loading = false; st.err = r && r.status ? errKey(r) : "errors.network"; draw(); });
  }
  function refresh() { loadStats().then(function () { return load(st.tab, true); }); if (st.detail && st.detail.id) openDetail(st.detail.id, true); }

  /* ---------- rendering ---------- */
  function draw() {
    root = root || $("#admin-panel");
    var gt = $("#admin-gate"), main = $("#admin-main"), g = gate();
    if (!root || !gt || !main) return;
    gt.hidden = !g; main.hidden = !!g;
    if (g) { gt.textContent = t(g); return; }
    if (tabs().indexOf(st.tab) < 0) st.tab = "queue";
    var s = st.stats, count = { queue: s && s.pendingVersions, reports: s && s.openReports };
    var statsHTML = s ? '<div class="stats" aria-label="' + esc(t("adm.stats_label")) + '">' +
      stat(t("admin.stat_pending"), s.pendingVersions) + stat(t("admin.stat_reports"), s.openReports) +
      (isAdmin() ? stat(t("admin.stat_users"), s.users) + stat(t("adm.stat_apps"), s.apps) : "") + "</div>" : "";
    var tabsHTML = '<div class="tabs" role="tablist" aria-label="' + esc(t("adm.tabs_label")) + '">' + tabs().map(function (k) {
      var sel = k === st.tab, n = count[k];
      return '<button class="tab" type="button" role="tab" id="adm-tab-' + k + '" aria-selected="' + sel + '" aria-controls="adm-panel-' + k + '" tabindex="' + (sel ? 0 : -1) + '" data-adm-tab="' + k + '">' +
        esc(t("adm.tab_" + k)) + (n ? ' <span class="muted">(' + n + ")</span>" : "") + "</button>";
    }).join("") + "</div>";
    var body;
    if (st.loading && !st.data[st.tab]) body = '<p class="muted" role="status">' + esc(t("ded.loading")) + "</p>";
    else if (st.err) body = '<p class="error" role="alert">' + esc(t(st.err)) + ' <button class="link" type="button" data-adm="reload">' + esc(t("ded.retry")) + "</button></p>";
    else body = renderTab(st.tab);
    root.innerHTML = statsHTML + tabsHTML + '<div class="tabpanel" role="tabpanel" id="adm-panel-' + st.tab + '" aria-labelledby="adm-tab-' + st.tab + '" tabindex="0">' + body + "</div>";
    Array.prototype.forEach.call(root.querySelectorAll(".panel, .stat"), function (el) { el.classList.add("in"); });
    if (st.refocus) {
      var f = root.querySelector('[data-adm="' + st.refocus.act + '"][data-id="' + st.refocus.id + '"]');
      if (f) f.focus();
      st.refocus = null;
    }
  }
  function stat(label, val) { return '<div class="stat"><span class="stat__label">' + esc(label) + '</span><span class="stat__value">' + esc(P.I.formatNumber(val || 0)) + "</span></div>"; }
  function renderTab(tab) {
    var d = st.data[tab];
    if (!d) return "";
    return ({ queue: queueHTML, reports: reportsHTML, users: usersHTML, apps: appsHTML, developers: developersHTML, categories: categoriesHTML, audit: auditHTML })[tab](d);
  }

  /* ----- queue ----- */
  function queueHTML(d) {
    var rows = d.subs.map(function (s) {
      var name = esc(s.name) + " " + esc(s.version), acts = [];
      acts.push(btn("q-detail", s.versionId, "adm.details", name));
      if (!s.mine) acts.push(btn("q-claim", s.versionId, "adm.claim", name));
      if (s.stage === "under_review" && (s.mine || isAdmin())) acts.push(btn("q-release", s.versionId, "adm.release", name));
      acts.push(btn("q-decide", s.versionId, "adm.decide", name, "btn--primary"));
      return "<tr><td>" + esc(s.name) + '<br><span class="muted">' + esc(s.version) + (s.versionCode ? " (" + s.versionCode + ")" : "") + "</span></td><td>" + esc(s.developer) + (s.developerVerified ? " ✓" : "") + "</td><td>" +
        stageBadge(s.stage) + (s.assignedName ? '<br><span class="muted">' + esc(t("adm.reviewer")) + ": " + esc(s.assignedName) + "</span>" : "") + "</td><td>" + esc(date(s.createdAt)) + '</td><td><div class="row-actions">' + acts.join("") + "</div></td></tr>";
    });
    var studio = d.studio.map(function (v) {
      return "<tr><td>" + esc(v.title) + '<br><span class="muted">' + esc(v.platform) + "</span> " + (/^https:\/\//.test(v.url) ? '<a class="link" href="' + esc(v.url) + '" target="_blank" rel="noopener noreferrer">' + esc(t("adm.open_link")) + "</a>" : "") +
        '</td><td><div class="row-actions">' + btn("s-approve", v.id, "admin.approve", esc(v.title), "btn--primary") + btn("s-reject", v.id, "admin.reject", esc(v.title)) + "</div></td></tr>";
    });
    return '<section class="panel"><h2>' + esc(t("admin.pending")) + "</h2>" + (rows.length ? table(["admin.col_app", "admin.col_dev", "adm.col_stage", "admin.col_date", "admin.col_action"], rows) : empty("admin.queue_empty")) + "</section>" +
      (st.detail ? detailHTML() : "") +
      '<section class="panel"><h2>' + esc(t("admin.studio_title")) + "</h2>" + (studio.length ? table(["admin.col_video", "admin.col_action"], studio) : empty("admin.studio_empty")) + "</section>";
  }
  function openDetail(id, quiet) {
    if (!quiet) { st.detail = { id: id, loading: true }; draw(); }
    api("GET", "/api/admin/versions/" + id).then(function (r) {
      if (r.status !== 200) { st.detail = null; toast(errKey(r), null, "error"); draw(); return; }
      st.detail = { id: id, data: r.data }; draw();
      if (!quiet) { var h = $("#adm-detail-title"); if (h) h.focus(); }
    }).catch(function () { st.detail = null; toast("errors.network", null, "error"); draw(); });
  }
  function detailHTML() {
    var D = st.detail;
    if (D.loading) return '<section class="panel" role="status">' + esc(t("ded.loading")) + "</section>";
    var d = D.data, a = d.app, v = d.version, mine = d.assignedTo && P.session.user && d.assignedTo === P.session.user.id;
    var shots = a.screenshots.map(function (u, i) { return '<li class="media"><img src="' + esc(u) + '" alt="' + esc(t("ded.shot_alt", { n: i + 1 })) + '" loading="lazy"></li>'; }).join("");
    var ev = d.events.map(function (e) {
      return "<li><strong>" + esc(EVENTS.indexOf(e.action) > -1 ? t("adm.ev_" + e.action) : e.action) + "</strong> " + (e.internal ? '<em class="muted">(' + esc(t("adm.internal")) + ")</em> " : "") +
        '<span class="muted">' + esc(e.actor || "—") + " · " + esc(stamp(e.at)) + "</span>" + (e.note ? "<p>" + esc(e.note) + "</p>" : "") + "</li>";
    }).join("");
    var acts = [];
    if (v.stage === "submitted" || v.stage === "under_review") {
      if (!mine) acts.push(btn("q-claim", v.id, "adm.claim", esc(a.name)));
      if (v.stage === "under_review" && (mine || isAdmin())) acts.push(btn("q-release", v.id, "adm.release", esc(a.name)));
      acts.push(btn("q-decide", v.id, "adm.decide", esc(a.name), "btn--primary"));
    }
    acts.push(btn("q-note", v.id, "adm.note_add", esc(a.name)));
    if (isAdmin() && v.stage === "approved") acts.push(btn("v-publish", v.id, "ded.publish", esc(a.name), "btn--primary"));
    if (isAdmin() && v.stage === "published") acts.push(btn("v-unpublish", v.id, "adm.unpublish", esc(a.name)));
    acts.push(btn("q-close", v.id, "adm.close", esc(a.name)));
    return '<section class="panel" aria-labelledby="adm-detail-title"><h2 id="adm-detail-title" tabindex="-1">' + esc(a.name) + " " + stageBadge(v.stage) + "</h2>" +
      '<div class="media-grid">' + (a.icon ? '<figure class="media"><img src="' + esc(a.icon) + '" alt="' + esc(t("ded.icon_alt", { name: a.name })) + '" width="96" height="96"></figure>' : "") + "</div>" +
      '<p class="muted">' + esc(a.developer) + (a.developerVerified ? " ✓" : "") + " · " + esc(P.catLabel(a.category)) + (a.tags.length ? " · " + esc(a.tags.join(", ")) : "") + "</p>" +
      (a.shortDesc ? "<p><strong>" + esc(a.shortDesc) + "</strong></p>" : "") + "<p>" + esc(a.description) + "</p>" +
      (a.features.length ? "<ul>" + a.features.map(function (f) { return "<li>" + esc(f) + "</li>"; }).join("") + "</ul>" : "") +
      (shots ? '<ul class="media-grid" aria-label="' + esc(t("ded.screenshots")) + '">' + shots + "</ul>" : "") +
      '<dl class="info"><div><dt>' + esc(t("dev.version")) + "</dt><dd>" + esc(v.version) + (v.versionCode ? " (" + v.versionCode + ")" : "") + "</dd></div>" +
      (v.minSdk ? "<div><dt>" + esc(t("dev.min_sdk")) + "</dt><dd>" + esc(v.minSdk) + "</dd></div>" : "") +
      (v.abis && v.abis.length ? "<div><dt>" + esc(t("dev.abis")) + "</dt><dd>" + esc(v.abis.join(", ")) + "</dd></div>" : "") +
      "<div><dt>" + esc(t("adm.file_size")) + "</dt><dd>" + esc(v.size ? (v.size / 1048576).toFixed(1) + " MB" : "—") + "</dd></div>" +
      (v.sha256 ? "<div><dt>SHA-256</dt><dd><code>" + esc(v.sha256) + "</code></dd></div>" : "") + "</dl>" +
      (v.changelog ? "<h3>" + esc(t("dev.release_notes")) + "</h3><p>" + esc(v.changelog) + "</p>" : "") +
      "<h3>" + esc(t("adm.events")) + "</h3>" + (ev ? '<ol class="feedback">' + ev + "</ol>" : empty("ded.no_feedback")) +
      '<div class="row-actions">' + acts.join("") + "</div></section>";
  }
  function decide(id, name) {
    U.ask({ title: "adm.decide_title", params: { name: name }, confirm: "adm.decide_confirm",
      fields: [
        { name: "decision", type: "select", label: "adm.decision", value: "approve", options: [{ value: "approve", label: t("admin.approve") }, { value: "request_changes", label: t("adm.request_changes") }, { value: "reject", label: t("admin.reject") }] },
        { name: "note", type: "textarea", label: "adm.note", maxLength: 500, hint: "adm.note_hint" }],
      run: function (v) {
        if (v.decision !== "approve" && v.note.length < 3) return { ok: false, error: "adm.err_note_required" };
        return call("POST", "/api/admin/versions/" + id + "/review", { decision: v.decision, reason: v.note }).then(function (r) { return r.ok ? { ok: true } : r; });
      } }).then(function (ok) { if (ok) { toast("adm.decided"); st.detail = null; refresh(); } });
  }
  function reasonDialog(o) {
    U.ask({ title: o.title, params: o.params, text: o.text, confirm: o.confirm, danger: o.danger,
      fields: [{ name: "reason", type: "textarea", label: o.label || "adm.reason", required: true, minLength: 3, maxLength: 500 }],
      run: function (v) { return call(o.method, o.url, o.body ? o.body(v) : { reason: v.reason }).then(function (r) { return r.ok ? { ok: true } : r; }); } })
      .then(function (ok) { if (ok) { toast(o.done); refresh(); } });
  }

  /* ----- reports ----- */
  function reportsHTML(d) {
    var app = d.app.map(function (r) {
      return "<tr><td>" + '<a class="link" href="#/app/' + esc(r.slug) + '">' + esc(r.name) + "</a></td><td>" + esc(reasonLabel("moderation.reason_", REPORT_REASONS, r.reason)) + (r.note ? '<br><span class="muted">' + esc(short(r.note, 200)) + "</span>" : "") +
        "</td><td>" + statusText(r.status) + "</td><td>" + esc(date(r.createdAt)) + "</td><td>" + (r.status === "open" ? '<div class="row-actions">' + btn("rep-app", r.id, "moderation.resolve", esc(r.name), "btn--primary", ' data-st="resolved"') + btn("rep-app", r.id, "adm.dismiss", esc(r.name), "btn--ghost", ' data-st="dismissed"') + "</div>" : "") + "</td></tr>";
    });
    var rev = d.review.map(function (r) {
      var removed = r.reviewStatus === "removed", open = r.status === "open", acts = [];
      if (open) acts.push(btn("rep-rev", r.id, "moderation.resolve", esc(r.appName), "btn--ghost", ' data-st="resolved"'), btn("rep-rev", r.id, "adm.dismiss", esc(r.appName), "btn--ghost", ' data-st="dismissed"'));
      if (!removed) acts.push(btn("rev-remove", r.reviewId, "adm.remove_review", esc(r.appName), "btn--danger"));
      return "<tr><td>" + '<a class="link" href="#/app/' + esc(r.slug) + '">' + esc(r.appName) + "</a><br><span class=\"muted\">" + esc(r.reviewer) + " · ★" + esc(r.rating) + "</span><p>" + esc(short(r.body, 160)) + "</p>" + (removed ? '<span class="muted">' + esc(t("adm.review_removed")) + "</span>" : "") +
        "</td><td>" + esc(reasonLabel("rv.reason_", REVIEW_REASONS, r.reason)) + (r.note ? '<br><span class="muted">' + esc(short(r.note, 200)) + "</span>" : "") + "</td><td>" + statusText(r.status) + "</td><td>" + esc(date(r.createdAt)) + '</td><td><div class="row-actions">' + acts.join("") + "</div></td></tr>";
    });
    return '<section class="panel"><h2>' + esc(t("adm.app_reports")) + "</h2>" + (app.length ? table(["moderation.col_target", "moderation.col_reason", "adm.col_status", "admin.col_date", "admin.col_action"], app) : empty("moderation.empty")) + "</section>" +
      '<section class="panel"><h2>' + esc(t("adm.review_reports")) + "</h2>" + (rev.length ? table(["adm.col_review", "moderation.col_reason", "adm.col_status", "admin.col_date", "admin.col_action"], rev) : empty("adm.no_review_reports")) + "</section>";
  }

  /* ----- users ----- */
  function sel(id, labelKey, val, opts) {
    return '<div class="field"><label for="' + id + '">' + esc(t(labelKey)) + '</label><select id="' + id + '"><option value="">' + esc(t("adm.any")) + "</option>" +
      opts.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === val ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("") + "</select></div>";
  }
  function usersHTML(d) {
    var u = st.users, from = d.total ? u.offset + 1 : 0, to = Math.min(u.offset + PAGE, d.total);
    var rows = d.users.map(function (x) {
      var who = esc(x.name || x.email);
      return "<tr><td>" + esc(x.name) + '<br><span class="muted">' + esc(x.email) + "</span></td><td>" + esc(t("adm.role_" + x.role)) + "</td><td>" + esc(t("adm.ustatus_" + x.status)) + (x.emailVerified ? "" : ' <span class="muted">· ' + esc(t("adm.unverified")) + "</span>") + "</td><td>" + esc(date(x.created_at)) +
        '</td><td><div class="row-actions">' + btn("u-role", x.id, "adm.change_role", who, "btn--ghost", ' data-role="' + esc(x.role) + '"') +
        (x.status === "suspended" ? btn("u-status", x.id, "adm.reactivate", who, "btn--ghost", ' data-st="active"') : btn("u-status", x.id, "adm.suspend", who, "btn--danger", ' data-st="suspended"')) + "</div></td></tr>";
    });
    return '<section class="panel"><h2>' + esc(t("adm.tab_users")) + '</h2><form class="toolbar" id="adm-users-form" role="search"><div class="field"><label for="adm-u-q">' + esc(t("adm.search")) + '</label><input id="adm-u-q" type="search" maxlength="60" value="' + esc(u.q) + '"></div>' +
      sel("adm-u-role", "adm.col_role", u.role, ROLES.map(function (r) { return [r, t("adm.role_" + r)]; })) + sel("adm-u-status", "adm.col_status", u.status, [["active", t("adm.ustatus_active")], ["suspended", t("adm.ustatus_suspended")]]) +
      '<button class="btn btn--primary btn--small" type="submit">' + esc(t("adm.search_btn")) + "</button></form>" +
      (rows.length ? table(["adm.col_user", "adm.col_role", "adm.col_status", "admin.col_date", "admin.col_action"], rows) : empty("adm.no_results")) +
      '<div class="row-actions"><button class="btn btn--ghost btn--small" type="button" data-adm="u-page" data-id="-1"' + (u.offset <= 0 ? " disabled" : "") + ">" + esc(t("adm.prev")) + '</button><span class="muted" role="status">' + esc(t("adm.range", { from: from, to: to, total: d.total })) +
      '</span><button class="btn btn--ghost btn--small" type="button" data-adm="u-page" data-id="1"' + (u.offset + PAGE >= d.total ? " disabled" : "") + ">" + esc(t("adm.next")) + "</button></div></section>";
  }

  /* ----- apps ----- */
  function appsHTML(d) {
    var rows = d.apps.map(function (a) {
      var nm = esc(a.name), vs = a.versions.map(function (v) {
        return "<li>" + esc(v.version) + " " + stageBadge(v.stage) + (v.stage === "approved" ? " " + btn("v-publish", v.id, "ded.publish", nm + " " + esc(v.version), "btn--ghost") : "") + (v.stage === "published" ? " " + btn("v-unpublish", v.id, "adm.unpublish", nm + " " + esc(v.version), "btn--ghost") : "") + "</li>";
      }).join("");
      return "<tr><td>" + (a.status === "approved" ? '<a class="link" href="#/app/' + esc(a.slug) + '">' + nm + "</a>" : nm) + (a.verified ? " ✓" : "") + '<br><span class="muted">' + esc(a.developer) + " · " + esc(P.catLabel(a.category)) + "</span>" +
        (a.takedownReason ? '<br><span class="error">' + esc(a.takedownReason) + "</span>" : "") + "</td><td>" + esc(t("adm.appstatus_" + a.status)) + '</td><td><ul class="plain">' + vs + '</ul></td><td><div class="row-actions">' +
        btn("a-edit", a.id, "adm.edit_meta", nm) + btn("a-verify", a.id, a.verified ? "adm.unverify" : "adm.verify", nm, "btn--ghost", ' data-v="' + (a.verified ? "0" : "1") + '"') +
        (a.status === "suspended" ? btn("a-restore", a.id, "adm.restore", nm) : btn("a-suspend", a.id, "adm.suspend_app", nm)) + btn("a-remove", a.id, "adm.remove_app", nm, "btn--danger") + "</div></td></tr>";
    });
    return '<section class="panel"><h2>' + esc(t("adm.tab_apps")) + '</h2><form class="toolbar" id="adm-apps-form" role="search"><div class="field"><label for="adm-a-q">' + esc(t("adm.search")) + '</label><input id="adm-a-q" type="search" maxlength="60" value="' + esc(st.apps.q) + '"></div>' +
      sel("adm-a-status", "adm.col_status", st.apps.status, ["draft", "pending", "approved", "rejected", "suspended"].map(function (s) { return [s, t("adm.appstatus_" + s)]; })) +
      '<button class="btn btn--primary btn--small" type="submit">' + esc(t("adm.search_btn")) + "</button></form>" +
      (rows.length ? table(["admin.col_app", "adm.col_status", "adm.col_versions", "admin.col_action"], rows) : empty("adm.no_results")) + "</section>";
  }
  function editMeta(id) {
    api("GET", "/api/dev/apps/" + id).then(function (r) {
      if (r.status !== 200) { toast(errKey(r), null, "error"); return; }
      var a = r.data.app;
      U.ask({ title: "adm.edit_meta_title", params: { name: a.name }, confirm: "settings.save",
        fields: [
          { name: "name", type: "text", label: "dev.name", required: true, minLength: 2, maxLength: 60, value: a.name },
          { name: "shortDesc", type: "text", label: "dev.short_desc", maxLength: 80, value: a.shortDesc },
          { name: "description", type: "textarea", label: "dev.full_desc", required: true, minLength: 10, maxLength: 4000, value: a.description },
          { name: "category", type: "select", label: "dev.category", value: a.category, options: P.cats().map(function (c) { return { value: c, label: P.catLabel(c) }; }) },
          { name: "tags", type: "text", label: "ded.tags", hint: "ded.tags_hint", maxLength: 300, value: a.tags.join(", ") },
          { name: "features", type: "textarea", label: "ded.features", maxLength: 900, value: a.features.join("\n") }],
        run: function (v) {
          var body = { name: v.name, shortDesc: v.shortDesc, description: v.description, category: v.category,
            tags: v.tags.split(",").map(function (x) { return x.trim(); }).filter(Boolean), features: v.features.split("\n").map(function (x) { return x.trim(); }).filter(Boolean) };
          return call("PATCH", "/api/admin/apps/" + id, body).then(function (x) { return x.ok ? { ok: true } : x; });
        } }).then(function (ok) { if (ok) { toast("ded.saved"); refresh(); } });
    }).catch(function () { toast("errors.network", null, "error"); });
  }

  /* ----- developers (verification) ----- */
  function developersHTML(list) {
    var items = list.map(function (v) {
      var nm = esc(v.legalName || v.name), acts = [];
      if (v.status === "pending") acts.push(btn("d-approve", v.id, "admin.approve", nm, "btn--primary"), btn("d-reject", v.id, "admin.reject", nm, "btn--danger"));
      if (v.status === "approved") acts.push(btn("d-revoke", v.userId, "adm.revoke", nm, "btn--ghost"));
      return '<li class="panel"><h3>' + esc(v.legalName) + " " + '<span class="muted">(' + esc(v.kind) + ")</span> · " + statusText(v.status) + '</h3><p class="muted">' + esc(v.name) + " · " + esc(v.email) + " · " + esc(date(v.createdAt)) + "</p>" +
        (v.website ? "<p>" + (/^https:\/\//.test(v.website) ? '<a class="link" href="' + esc(v.website) + '" target="_blank" rel="noopener noreferrer nofollow">' + esc(v.website) + "</a>" : esc(v.website)) + "</p>" : "") +
        "<p><strong>" + esc(t("adm.evidence")) + ":</strong> " + esc(v.evidence) + "</p><p><strong>" + esc(t("adm.proof_code")) + ":</strong> <code>" + esc(v.proofCode) + "</code></p>" +
        (v.decisionNote ? "<p><strong>" + esc(t("adm.decision_note")) + ":</strong> " + esc(v.decisionNote) + "</p>" : "") + (acts.length ? '<div class="row-actions">' + acts.join("") + "</div>" : "") + "</li>";
    }).join("");
    return '<section class="panel"><h2>' + esc(t("adm.tab_developers")) + '</h2><div class="toolbar">' + sel("adm-v-status", "adm.col_status", st.vstatus, ["pending", "approved", "rejected"].map(function (s) { return [s, t("adm.vs_" + s)]; })) + "</div>" +
      (items ? '<ul class="plain">' + items + "</ul>" : empty("adm.no_verifications")) + "</section>";
  }
  function verifyDialog(id, approve, name) {
    U.ask({ title: approve ? "adm.approve_dev_title" : "adm.reject_dev_title", params: { name: name }, confirm: approve ? "admin.approve" : "admin.reject", danger: !approve,
      fields: [{ name: "note", type: "textarea", label: "adm.note", required: !approve, minLength: approve ? 0 : 3, maxLength: 500 }],
      run: function (v) { return call("POST", "/api/admin/verifications/" + id + "/decision", { decision: approve ? "approve" : "reject", note: v.note }).then(function (r) { return r.ok ? { ok: true } : r; }); } })
      .then(function (ok) { if (ok) { toast("adm.decided"); refresh(); } });
  }

  /* ----- categories ----- */
  function categoriesHTML(list) {
    var rows = list.map(function (c) {
      var lbl = c.builtin ? P.catLabel(c.slug) : [c.labels.en, c.labels.hi, c.labels.hinglish].join(" / "), nm = esc(c.slug);
      return "<tr><td><code>" + esc(c.slug) + "</code></td><td>" + esc(lbl) + (c.builtin ? ' <span class="muted">(' + esc(t("adm.builtin")) + ")</span>" : "") + "</td><td>" + esc(c.apps || 0) + "</td><td>" + esc(t(c.active ? "adm.active" : "adm.inactive")) + '</td><td><div class="row-actions">' +
        btn("c-toggle", c.slug, c.active ? "adm.deactivate" : "adm.activate", nm, "btn--ghost", ' data-v="' + (c.active ? "0" : "1") + '"') + (c.builtin ? "" : btn("c-delete", c.slug, "ded.delete", nm, "btn--danger")) + "</div></td></tr>";
    });
    return '<section class="panel"><h2>' + esc(t("adm.tab_categories")) + '</h2><form class="form" id="adm-cat-form" novalidate><h3>' + esc(t("adm.add_category")) + "</h3>" +
      cfield("adm-c-slug", "adm.cat_slug", 'maxlength="24" autocapitalize="none" spellcheck="false"') + cfield("adm-c-en", "adm.cat_label_en", 'maxlength="40"') + cfield("adm-c-hi", "adm.cat_label_hi", 'maxlength="40" lang="hi"') + cfield("adm-c-hing", "adm.cat_label_hinglish", 'maxlength="40"') +
      '<p class="error" id="adm-c-error" role="alert" hidden></p><button class="btn btn--primary" type="submit">' + esc(t("adm.add")) + "</button></form>" + table(["adm.cat_slug", "adm.col_label", "adm.col_apps", "adm.col_status", "admin.col_action"], rows) + "</section>";
  }
  function cfield(id, label, extra) { return '<div class="field"><label for="' + id + '">' + esc(t(label)) + '</label><input id="' + id + '" type="text" ' + extra + "></div>"; }
  function addCategory() {
    var slug = $("#adm-c-slug").value.trim().toLowerCase(), en = $("#adm-c-en").value.trim(), er = $("#adm-c-error");
    function show(k) { er.hidden = !k; er.textContent = k ? t(k) : ""; }
    show(null);
    if (!/^[a-z][a-z0-9-]{1,23}$/.test(slug)) { show("adm.err_slug_invalid"); $("#adm-c-slug").focus(); return; }
    if (!en) { show("adm.err_validation"); $("#adm-c-en").focus(); return; }
    call("POST", "/api/admin/categories", { slug: slug, labelEn: en, labelHi: $("#adm-c-hi").value.trim(), labelHinglish: $("#adm-c-hing").value.trim() }).then(function (r) {
      if (!r.ok) { show(r.error); return; }
      toast("adm.category_added"); P.reloadCategories(); load("categories", true);
    });
  }

  /* ----- audit ----- */
  function auditRows(logs) {
    return logs.map(function (l) {
      var det = l.detail ? short(typeof l.detail === "string" ? l.detail : JSON.stringify(l.detail), 140) : "";
      return "<tr><td>" + esc(stamp(l.created_at)) + "</td><td>" + esc(l.actorEmail || "—") + "</td><td><code>" + esc(l.action) + "</code></td><td>" + esc(l.target || "") + (det ? '<br><span class="muted">' + esc(det) + "</span>" : "") + "</td></tr>";
    });
  }
  function auditHTML(d) {
    return '<section class="panel"><h2>' + esc(t("adm.tab_audit")) + '</h2><form class="toolbar" id="adm-audit-form" role="search"><div class="field"><label for="adm-au-q">' + esc(t("adm.search")) + '</label><input id="adm-au-q" type="search" maxlength="60" value="' + esc(st.audit.q) + '"></div>' +
      '<button class="btn btn--primary btn--small" type="submit">' + esc(t("adm.search_btn")) + "</button></form>" +
      (d.logs.length ? table(["adm.col_time", "adm.col_actor", "adm.col_action_name", "adm.col_target"], auditRows(d.logs)) : empty("adm.no_results")) +
      (d.hasMore ? '<p><button class="btn btn--ghost" type="button" data-adm="au-more">' + esc(t("adm.load_more")) + "</button></p>" : "") + "</section>";
  }
  function auditMore() {
    var d = st.data.audit, last = d.logs[d.logs.length - 1]; if (!last) return;
    api("GET", "/api/admin/audit?limit=50&before=" + last.id + (st.audit.q ? "&q=" + encodeURIComponent(st.audit.q) : "")).then(function (r) {
      if (r.status !== 200) { toast(errKey(r), null, "error"); return; }
      var n = (r.data.logs || []).length;
      d.logs = d.logs.concat(r.data.logs || []); d.hasMore = !!r.data.hasMore; draw();
      var rows = root.querySelectorAll("#adm-panel-audit tbody tr");
      if (n && rows.length > n) { var c = rows[rows.length - n].querySelector("td"); if (c) { c.setAttribute("tabindex", "-1"); c.focus(); } }
    }).catch(function () { toast("errors.network", null, "error"); });
  }

  /* ---------- events ---------- */
  function onClick(e) {
    var tb = e.target.closest("[data-adm-tab]");
    if (tb) { selectTab(tb.getAttribute("data-adm-tab"), false); return; }
    var b = e.target.closest("[data-adm]"); if (!b) return;
    var a = b.getAttribute("data-adm"), id = b.getAttribute("data-id"), s = b.getAttribute("data-st"), v = b.getAttribute("data-v");
    remember(b);
    if (a === "reload") load();
    else if (a === "q-detail") openDetail(id);
    else if (a === "q-close") { st.detail = null; draw(); }
    else if (a === "q-claim") call("POST", "/api/admin/versions/" + id + "/claim").then(function (r) { if (r.ok) { toast("adm.claimed"); refresh(); } else failToast(r); });
    else if (a === "q-release") call("POST", "/api/admin/versions/" + id + "/release").then(function (r) { if (r.ok) { toast("adm.released"); refresh(); } else failToast(r); });
    else if (a === "q-decide") decide(id, queueName(id));
    else if (a === "q-note") U.ask({ title: "adm.note_add", confirm: "adm.note_save", fields: [{ name: "note", type: "textarea", label: "adm.internal_note", required: true, maxLength: 1000, hint: "adm.internal_hint" }],
      run: function (x) { return call("POST", "/api/admin/versions/" + id + "/note", { note: x.note }).then(function (r) { return r.ok ? { ok: true } : r; }); } }).then(function (ok) { if (ok) { toast("adm.note_saved"); refresh(); } });
    else if (a === "s-approve") call("POST", "/api/admin/studio/" + id + "/review", { decision: "approve" }).then(function (r) { if (r.ok) { toast("adm.decided"); refresh(); } else failToast(r); });
    else if (a === "s-reject") U.ask({ title: "adm.studio_reject_title", text: t("adm.studio_reject_text"), confirm: "admin.reject", danger: true,
      run: function () { return call("POST", "/api/admin/studio/" + id + "/review", { decision: "reject" }).then(function (r) { return r.ok ? { ok: true } : r; }); } }).then(function (ok) { if (ok) { toast("adm.decided"); refresh(); } });
    else if (a === "rep-app") call("PATCH", "/api/admin/reports/" + id, { status: s }).then(function (r) { if (r.ok) { toast("adm.report_updated"); refresh(); } else failToast(r); });
    else if (a === "rep-rev") call("PATCH", "/api/admin/review-reports/" + id, { status: s }).then(function (r) { if (r.ok) { toast("adm.report_updated"); refresh(); } else failToast(r); });
    else if (a === "rev-remove") reasonDialog({ title: "adm.remove_review_title", confirm: "adm.remove_review", danger: true, method: "POST", url: "/api/admin/reviews/" + id + "/remove", done: "adm.review_removed_toast" });
    else if (a === "u-page") { st.users.offset = Math.max(0, st.users.offset + Number(id) * PAGE); load("users"); }
    else if (a === "u-role") U.ask({ title: "adm.change_role_title", confirm: "settings.save",
      fields: [{ name: "role", type: "select", label: "adm.col_role", value: b.getAttribute("data-role"), options: ROLES.map(function (r) { return { value: r, label: t("adm.role_" + r) }; }) }],
      run: function (x) { return call("PATCH", "/api/admin/users/" + id, { role: x.role }).then(function (r) { return r.ok ? { ok: true } : r; }); } }).then(function (ok) { if (ok) { toast("adm.user_updated"); refresh(); } });
    else if (a === "u-status") U.ask({ title: s === "suspended" ? "adm.suspend_title" : "adm.reactivate_title", text: t(s === "suspended" ? "adm.suspend_text" : "adm.reactivate_text"), confirm: s === "suspended" ? "adm.suspend" : "adm.reactivate", danger: s === "suspended",
      run: function () { return call("PATCH", "/api/admin/users/" + id, { status: s }).then(function (r) { return r.ok ? { ok: true } : r; }); } }).then(function (ok) { if (ok) { toast("adm.user_updated"); refresh(); } });
    else if (a === "a-edit") editMeta(id);
    else if (a === "a-verify") call("PATCH", "/api/admin/apps/" + id, { verified: v === "1" }).then(function (r) { if (r.ok) { toast("adm.app_updated"); refresh(); } else failToast(r); });
    else if (a === "a-suspend") reasonDialog({ title: "adm.suspend_app_title", text: t("adm.takedown_text"), confirm: "adm.suspend_app", danger: true, method: "PATCH", url: "/api/admin/apps/" + id, body: function (x) { return { status: "suspended", reason: x.reason }; }, done: "adm.app_updated" });
    else if (a === "a-restore") U.ask({ title: "adm.restore_title", text: t("adm.restore_text"), confirm: "adm.restore",
      run: function () { return call("PATCH", "/api/admin/apps/" + id, { status: "approved" }).then(function (r) { return r.ok ? { ok: true } : r; }); } }).then(function (ok) { if (ok) { toast("adm.app_updated"); refresh(); } });
    else if (a === "a-remove") reasonDialog({ title: "adm.remove_app_title", text: t("adm.remove_text"), confirm: "adm.remove_app", danger: true, method: "DELETE", url: "/api/admin/apps/" + id, done: "adm.app_removed" });
    else if (a === "v-publish") call("POST", "/api/admin/versions/" + id + "/publish").then(function (r) { if (r.ok) { toast("ded.published"); refresh(); } else failToast(r); });
    else if (a === "v-unpublish") reasonDialog({ title: "adm.unpublish_title", text: t("adm.takedown_text"), confirm: "adm.unpublish", danger: true, method: "POST", url: "/api/admin/versions/" + id + "/unpublish", done: "adm.unpublished" });
    else if (a === "d-approve") verifyDialog(id, true, devName(id));
    else if (a === "d-reject") verifyDialog(id, false, devName(id));
    else if (a === "d-revoke") U.ask({ title: "adm.revoke_title", text: t("adm.revoke_text"), confirm: "adm.revoke", danger: true,
      run: function () { return call("PATCH", "/api/admin/developers/" + id, { verified: false }).then(function (r) { return r.ok ? { ok: true } : r; }); } }).then(function (ok) { if (ok) { toast("adm.app_updated"); refresh(); } });
    else if (a === "c-toggle") call("PATCH", "/api/admin/categories/" + encodeURIComponent(id), { active: v === "1" }).then(function (r) { if (r.ok) { toast("adm.category_updated"); P.reloadCategories(); load("categories", true); } else failToast(r); });
    else if (a === "c-delete") U.ask({ title: "adm.delete_category_title", text: t("adm.delete_category_text", { slug: id }), confirm: "ded.delete", danger: true,
      run: function () { return call("DELETE", "/api/admin/categories/" + encodeURIComponent(id)).then(function (r) { return r.ok ? { ok: true } : r; }); } }).then(function (ok) { if (ok) { toast("adm.category_deleted"); P.reloadCategories(); load("categories", true); } });
    else if (a === "au-more") auditMore();
  }
  function queueName(versionId) {
    var q = st.data.queue, i, D = st.detail && st.detail.data;
    if (q) for (i = 0; i < q.subs.length; i++) if (String(q.subs[i].versionId) === String(versionId)) return q.subs[i].name + " " + q.subs[i].version;
    return D && D.app ? D.app.name + " " + D.version.version : "";
  }
  function devName(id) {
    var l = st.data.developers || [], i;
    for (i = 0; i < l.length; i++) if (String(l[i].id) === String(id)) return l[i].legalName;
    return "";
  }
  function selectTab(k, focus) {
    if (tabs().indexOf(k) < 0) return;
    st.tab = k; st.detail = null; st.err = null;
    if (st.data[k]) { draw(); load(k, true); } else load(k);
    if (focus) { var el = $("#adm-tab-" + k); if (el) el.focus(); }
  }
  function onKey(e) {
    var tb = e.target.closest && e.target.closest("[data-adm-tab]"); if (!tb) return;
    var list = tabs(), i = list.indexOf(tb.getAttribute("data-adm-tab")), n = i;
    if (e.key === "ArrowRight") n = (i + 1) % list.length;
    else if (e.key === "ArrowLeft") n = (i - 1 + list.length) % list.length;
    else if (e.key === "Home") n = 0;
    else if (e.key === "End") n = list.length - 1;
    else return;
    e.preventDefault(); selectTab(list[n], true);
  }
  function onSubmit(e) {
    var id = e.target.id;
    if (id === "adm-users-form") { e.preventDefault(); st.users.q = $("#adm-u-q").value.trim(); st.users.role = $("#adm-u-role").value; st.users.status = $("#adm-u-status").value; st.users.offset = 0; load("users"); }
    else if (id === "adm-apps-form") { e.preventDefault(); st.apps.q = $("#adm-a-q").value.trim(); st.apps.status = $("#adm-a-status").value; load("apps"); }
    else if (id === "adm-audit-form") { e.preventDefault(); st.audit.q = $("#adm-au-q").value.trim(); load("audit"); }
    else if (id === "adm-cat-form") { e.preventDefault(); addCategory(); }
  }
  function onChange(e) { if (e.target.id === "adm-v-status") { st.vstatus = e.target.value; load("developers"); } }

  var prev = window.PITARA_HOOK;
  window.PITARA_HOOK = function (view, arg, query) {
    if (prev) prev(view, arg, query);
    if (view !== "admin") { if (st.active) st = fresh(); return; }
    root = $("#admin-panel");
    if (!root) return;
    if (!root.getAttribute("data-bound")) {
      root.setAttribute("data-bound", "1");
      root.addEventListener("click", onClick); root.addEventListener("keydown", onKey); root.addEventListener("submit", onSubmit); root.addEventListener("change", onChange);
    }
    var u = P.session.user, uid = u ? u.id : null;
    if (!st.active || st.uid !== uid) {
      st = fresh(); st.active = true; st.uid = uid;
      if (gate()) { draw(); return; }
      loadStats().then(function () { load(st.tab); });
      return;
    }
    draw();
  };
})();
