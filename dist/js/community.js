/*
 * Pitara community: named collections page (#/collections), "add to collection" control on the app page,
 * public profile page (#/u/<handle>). All data comes from the real API; nothing is faked.
 * Public profile renders ONLY the sections the API returns (the server enforces privacy); e-mail is never shown.
 */
(function () {
  "use strict";
  var P = window.PITARA;
  if (!P) return;
  var t = P.t, esc = P.esc, api = P.api, I = P.I;
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function revealPanels(root) { $$(".panel", root).forEach(function (el) { el.classList.add("in"); }); }

  var curView = "";
  var st = { uid: null, colls: null, loading: false, catalog: null, catalogLoading: false, focus: null, appSlug: null, appOpen: false, prof: undefined, profKey: null, profSeq: 0 };

  function errKey(r, ctx) {
    var d = (r && r.data) || {};
    if (r.status === 409 && d.error === "too_many") return ctx === "item" ? "coll.err_too_many_items" : "coll.err_too_many_collections";
    if (r.status === 404) return "coll.err_not_found";
    if (r.status === 401) return "coll.login_needed";
    if (r.status === 400 || d.error === "validation") return "validation.required";
    return "auth.server_error";
  }
  function setColl(c) {
    if (!st.colls) return;
    for (var i = 0; i < st.colls.length; i++) if (st.colls[i].id === c.id) { st.colls[i] = c; return; }
    st.colls.unshift(c);
  }
  function loadColls() {
    if (st.loading) return Promise.resolve();
    st.loading = true;
    return api("GET", "/api/me/collections").then(function (r) {
      st.loading = false;
      st.colls = r.status === 200 && r.data && Array.isArray(r.data.collections) ? r.data.collections : [];
      if (r.status !== 200) P.toast(errKey(r), null, "error");
    }).catch(function () { st.loading = false; st.colls = []; P.toast("errors.network", null, "error"); });
  }
  function loadCatalog() {
    if (st.catalog || st.catalogLoading) return;
    st.catalogLoading = true;
    api("GET", "/api/apps").then(function (r) {
      st.catalogLoading = false;
      st.catalog = r.status === 200 && r.data && Array.isArray(r.data.apps) ? r.data.apps.map(function (a) { return { slug: a.slug, name: a.name }; }) : [];
      if (curView === "collections") drawCollections();
    }).catch(function () { st.catalogLoading = false; st.catalog = []; });
  }

  /* ---------------- collections page ---------------- */
  function collHTML(c) {
    var have = {}; c.items.forEach(function (i) { have[i.slug] = 1; });
    var opts = (st.catalog || []).filter(function (a) { return !have[a.slug]; }).map(function (a) { return '<option value="' + esc(a.slug) + '">' + esc(a.name) + "</option>"; }).join("");
    var items = c.items.length ? '<ul class="coll__items">' + c.items.map(function (i) {
      return '<li><a class="link" href="#/app/' + encodeURIComponent(i.slug) + '">' + esc(i.name) + '</a><button type="button" class="btn btn--ghost btn--small" data-act="rm" data-id="' + c.id + '" data-slug="' + esc(i.slug) + '" aria-label="' + esc(t("coll.remove_label", { name: i.name })) + '">' + esc(t("coll.remove")) + "</button></li>";
    }).join("") + "</ul>" : '<p class="muted">' + esc(t("coll.no_apps")) + "</p>";
    return '<article class="panel coll" data-coll="' + c.id + '" aria-labelledby="coll-h-' + c.id + '">' +
      '<div class="coll__head"><h2 id="coll-h-' + c.id + '" tabindex="-1">' + esc(c.name) + '</h2><span class="coll__tag">' + esc(t(c.isPublic ? "coll.is_public" : "coll.is_private")) + "</span></div>" +
      (c.description ? '<p class="muted prose-pre">' + esc(c.description) + "</p>" : "") +
      '<p class="card__meta"><span>' + esc(t("coll.apps_count", { count: c.items.length })) + "</span></p>" + items +
      '<form class="coll__add" data-act="add" data-id="' + c.id + '" novalidate><div class="field"><label for="coll-add-' + c.id + '">' + esc(t("coll.add_app")) + '</label>' +
        '<select id="coll-add-' + c.id + '" name="slug"><option value="">' + esc(t("coll.choose_app")) + "</option>" + opts + "</select></div>" +
        '<button type="submit" class="btn btn--primary btn--small">' + esc(t("coll.add")) + "</button></form>" +
      '<div class="row-actions coll__actions">' +
        '<button type="button" class="btn btn--ghost btn--small" data-act="edit" data-id="' + c.id + '">' + esc(t("coll.edit")) + "</button>" +
        '<button type="button" class="btn btn--ghost btn--small" data-act="toggle" data-id="' + c.id + '" aria-pressed="' + (c.isPublic ? "true" : "false") + '">' + esc(t(c.isPublic ? "coll.make_private" : "coll.make_public_btn")) + "</button>" +
        '<button type="button" class="btn btn--ghost btn--small" data-act="del" data-id="' + c.id + '">' + esc(t("coll.delete")) + "</button></div></article>";
  }
  function drawCollections() {
    var root = $("#collections-root");
    if (!root) return;
    if (!root.getAttribute("data-bound")) {
      root.setAttribute("data-bound", "1");
      root.addEventListener("click", onCollClick);
      root.addEventListener("submit", onCollSubmit);
    }
    var u = P.session.user;
    if (!u) { root.innerHTML = '<div class="empty"><h2>' + esc(t("coll.login_needed")) + '</h2><a class="btn btn--primary" href="#/login">' + esc(t("coll.login")) + "</a></div>"; revealPanels(root); return; }
    if (st.colls === null) { root.innerHTML = '<p class="muted" role="status">' + esc(t("coll.loading")) + "</p>"; loadColls().then(function () { if (curView === "collections") drawCollections(); }); return; }
    if (!st.catalog) loadCatalog();
    root.innerHTML = '<p class="muted">' + esc(t("coll.intro")) + "</p>" +
      '<section class="panel" aria-labelledby="coll-new-t"><h2 id="coll-new-t">' + esc(t("coll.new_title")) + "</h2>" +
      '<form class="form" id="coll-create" novalidate>' +
        '<div class="field"><label for="coll-name">' + esc(t("coll.name")) + ' *</label><input id="coll-name" name="name" type="text" maxlength="60" required></div>' +
        '<div class="field"><label for="coll-desc">' + esc(t("coll.desc")) + '</label><textarea id="coll-desc" name="description" rows="2" maxlength="200"></textarea></div>' +
        '<label class="check"><input type="checkbox" name="isPublic"><span>' + esc(t("coll.make_public")) + "</span></label>" +
        '<p class="hint">' + esc(t("coll.public_hint")) + '</p><p class="error" role="alert" hidden></p>' +
        '<div class="row-actions"><button type="submit" class="btn btn--primary">' + esc(t("coll.create")) + "</button></div></form></section>" +
      (st.colls.length ? '<div class="coll-list">' + st.colls.map(collHTML).join("") + "</div>" : '<div class="empty"><p>' + esc(t("coll.empty")) + "</p></div>");
    revealPanels(root);
    if (st.focus) { var f = $(st.focus, root); st.focus = null; if (f) f.focus(); }
  }
  function byId(id) { id = Number(id); return (st.colls || []).filter(function (c) { return c.id === id; })[0]; }
  function patch(c, body) {
    return api("PATCH", "/api/me/collections/" + c.id, body).then(function (r) {
      if (r.status === 200) { setColl(r.data.collection); return { ok: true }; }
      return { ok: false, error: errKey(r) };
    }).catch(function () { return { ok: false, error: "errors.network" }; });
  }
  function onCollClick(e) {
    var b = e.target.closest("[data-act]");
    if (!b || b.tagName === "FORM") return;
    var act = b.getAttribute("data-act"), c = byId(b.getAttribute("data-id"));
    if (!c) return;
    if (act === "toggle") {
      b.disabled = true;
      patch(c, { isPublic: !c.isPublic }).then(function (r) {
        if (!r.ok) { b.disabled = false; P.toast(r.error, null, "error"); return; }
        st.focus = '[data-act="toggle"][data-id="' + c.id + '"]'; P.toast("coll.saved"); drawCollections();
      });
    } else if (act === "edit") {
      window.PITARA_UI.ask({ title: "coll.edit_title", fields: [
        { name: "name", label: "coll.name", required: true, maxLength: 60, value: c.name },
        { name: "description", type: "textarea", label: "coll.desc", maxLength: 200, value: c.description },
        { name: "isPublic", type: "select", label: "coll.visibility", value: c.isPublic ? "1" : "0", options: [{ value: "0", label: t("coll.is_private") }, { value: "1", label: t("coll.is_public") }] }
      ], run: function (v) { return patch(c, { name: v.name, description: v.description, isPublic: v.isPublic === "1" }); } }).then(function (ok) {
        if (ok) { st.focus = '[data-act="edit"][data-id="' + c.id + '"]'; P.toast("coll.saved"); drawCollections(); }
      });
    } else if (act === "del") {
      window.PITARA_UI.ask({ title: "coll.delete_title", text: t("coll.delete_text", { name: c.name }), confirm: "coll.delete", danger: true, run: function () {
        return api("DELETE", "/api/me/collections/" + c.id).then(function (r) { return r.status === 200 ? { ok: true } : { ok: false, error: errKey(r) }; }).catch(function () { return { ok: false, error: "errors.network" }; });
      } }).then(function (ok) {
        if (ok) { st.colls = st.colls.filter(function (x) { return x.id !== c.id; }); st.focus = "#coll-name"; P.toast("coll.deleted"); drawCollections(); }
      });
    } else if (act === "rm") {
      var slug = b.getAttribute("data-slug"); b.disabled = true;
      api("DELETE", "/api/me/collections/" + c.id + "/items/" + encodeURIComponent(slug)).then(function (r) {
        if (r.status !== 200) { b.disabled = false; P.toast(errKey(r, "item"), null, "error"); return; }
        setColl(r.data.collection); st.focus = "#coll-h-" + c.id; drawCollections();
      }).catch(function () { b.disabled = false; P.toast("errors.network", null, "error"); });
    }
  }
  function onCollSubmit(e) {
    var f = e.target;
    if (f.id === "coll-create") {
      e.preventDefault();
      var err = $(".error", f), name = f.elements.name.value.trim();
      err.hidden = true; f.elements.name.removeAttribute("aria-invalid");
      if (!name) { f.elements.name.setAttribute("aria-invalid", "true"); err.textContent = t("validation.required"); err.hidden = false; f.elements.name.focus(); return; }
      var btn = $("[type=submit]", f); btn.disabled = true;
      api("POST", "/api/me/collections", { name: name, description: f.elements.description.value.trim(), isPublic: f.elements.isPublic.checked }).then(function (r) {
        btn.disabled = false;
        if (r.status === 201) { setColl(r.data.collection); st.focus = "#coll-h-" + r.data.collection.id; P.toast("coll.created"); drawCollections(); }
        else { err.textContent = t(errKey(r)); err.hidden = false; }
      }).catch(function () { btn.disabled = false; err.textContent = t("errors.network"); err.hidden = false; });
    } else if (f.getAttribute("data-act") === "add") {
      e.preventDefault();
      var c = byId(f.getAttribute("data-id")), sel = f.elements.slug;
      if (!c) return;
      if (!sel.value) { sel.setAttribute("aria-invalid", "true"); sel.focus(); return; }
      sel.removeAttribute("aria-invalid");
      api("PUT", "/api/me/collections/" + c.id + "/items/" + encodeURIComponent(sel.value)).then(function (r) {
        if (r.status !== 200) { P.toast(errKey(r, "item"), null, "error"); return; }
        setColl(r.data.collection); st.focus = "#coll-add-" + c.id; drawCollections();
      }).catch(function () { P.toast("errors.network", null, "error"); });
    }
  }

  /* ---------------- "add to collection" on the app page ---------------- */
  function memberOf(c, slug) { return c.items.some(function (i) { return i.slug === slug; }); }
  function drawAppPanel(slug) {
    var panel = $("#coll-add");
    if (!panel || panel.hidden) return;
    var u = P.session.user;
    if (st.colls === null) { panel.innerHTML = '<p class="muted" role="status">' + esc(t("coll.loading")) + "</p>"; loadColls().then(function () { if ($("#coll-add")) drawAppPanel(slug); }); return; }
    panel.innerHTML = '<h2>' + esc(t("coll.app_panel_title")) + "</h2>" +
      (st.colls.length ? '<div class="fieldset">' + st.colls.map(function (c) {
        return '<label class="check"><input type="checkbox" data-cid="' + c.id + '"' + (memberOf(c, slug) ? " checked" : "") + "><span>" + esc(c.name) + " <span class=\"muted\">(" + esc(t(c.isPublic ? "coll.is_public" : "coll.is_private")) + ")</span></span></label>";
      }).join("") + "</div>" : '<p class="muted">' + esc(t("coll.app_none")) + "</p>") +
      '<form class="coll__add" id="coll-quick" novalidate><div class="field"><label for="coll-quick-name">' + esc(t("coll.name")) + '</label><input id="coll-quick-name" name="name" type="text" maxlength="60"></div>' +
      '<button type="submit" class="btn btn--primary btn--small">' + esc(t("coll.app_create")) + '</button></form><p class="error" role="alert" hidden></p>' +
      '<p><a class="link" href="#/collections">' + esc(t("coll.app_manage")) + "</a></p>";
    revealPanels(panel);
    $$("input[data-cid]", panel).forEach(function (cb) {
      cb.addEventListener("change", function () {
        var c = byId(cb.getAttribute("data-cid")), want = cb.checked, a = P.appById(slug); if (!c) return;
        cb.disabled = true;
        api(want ? "PUT" : "DELETE", "/api/me/collections/" + c.id + "/items/" + encodeURIComponent(slug)).then(function (r) {
          cb.disabled = false;
          if (r.status !== 200) { cb.checked = !want; P.toast(errKey(r, "item"), null, "error"); return; }
          setColl(r.data.collection);
          P.toast(want ? "coll.added" : "coll.removed", { name: a ? a.name : slug, collection: c.name });
        }).catch(function () { cb.disabled = false; cb.checked = !want; P.toast("errors.network", null, "error"); });
      });
    });
    var q = $("#coll-quick", panel);
    q.addEventListener("submit", function (e) {
      e.preventDefault();
      var err = $(".error", panel), name = q.elements.name.value.trim(); err.hidden = true;
      if (!name) { q.elements.name.setAttribute("aria-invalid", "true"); q.elements.name.focus(); return; }
      q.elements.name.removeAttribute("aria-invalid");
      api("POST", "/api/me/collections", { name: name, description: "", isPublic: false }).then(function (r) {
        if (r.status !== 201) { err.textContent = t(errKey(r)); err.hidden = false; return; }
        var c = r.data.collection;
        return api("PUT", "/api/me/collections/" + c.id + "/items/" + encodeURIComponent(slug)).then(function (r2) {
          setColl(r2.status === 200 ? r2.data.collection : c);
          if (r2.status !== 200) { err.textContent = t(errKey(r2, "item")); err.hidden = false; }
          else { var a = P.appById(slug); P.toast("coll.added", { name: a ? a.name : slug, collection: c.name }); }
          drawAppPanel(slug);
          var cb = $('input[data-cid="' + c.id + '"]', $("#coll-add")); if (cb) cb.focus();
        });
      }).catch(function () { err.textContent = t("errors.network"); err.hidden = false; });
    });
  }
  function appControl(slug) {
    var actions = $("#app-detail .detail__actions");
    if (!actions || !P.isLive()) return;
    if (st.appSlug !== slug) { st.appSlug = slug; st.appOpen = false; }
    $$("[data-coll-open], #coll-add", $("#app-detail")).forEach(function (el) { el.parentNode.removeChild(el); });
    var u = P.session.user, report = $("[data-report]", actions), btn;
    if (!u) {
      btn = document.createElement("a"); btn.className = "btn btn--ghost"; btn.href = "#/login"; btn.setAttribute("data-coll-open", "login"); btn.textContent = t("coll.app_add_login");
      actions.insertBefore(btn, report);
      return;
    }
    btn = document.createElement("button"); btn.type = "button"; btn.className = "btn btn--ghost"; btn.setAttribute("data-coll-open", "1");
    btn.setAttribute("aria-expanded", st.appOpen ? "true" : "false"); btn.setAttribute("aria-controls", "coll-add"); btn.textContent = t("coll.app_add");
    actions.insertBefore(btn, report);
    var panel = document.createElement("section"); panel.className = "panel coll-add"; panel.id = "coll-add"; panel.hidden = !st.appOpen; panel.setAttribute("aria-live", "polite");
    actions.parentNode.insertBefore(panel, actions.nextSibling);
    btn.addEventListener("click", function () {
      st.appOpen = !st.appOpen; btn.setAttribute("aria-expanded", st.appOpen ? "true" : "false"); panel.hidden = !st.appOpen;
      if (st.appOpen) { drawAppPanel(slug); var f = $("input, a", panel); if (f) f.focus({ preventScroll: true }); }
    });
    if (st.appOpen) drawAppPanel(slug);
  }

  /* ---------------- public profile ---------------- */
  function appRow(a) {
    var ic = a.icon ? '<img class="prof__icon" src="' + esc(a.icon) + '" alt="" width="40" height="40" loading="lazy">' : '<span class="prof__icon prof__icon--fallback" aria-hidden="true">' + esc((a.name || "?").charAt(0).toUpperCase()) + "</span>";
    return "<li>" + ic + '<div class="prof__app"><a class="link" href="#/app/' + encodeURIComponent(a.slug) + '">' + esc(a.name) + "</a>" +
      '<span class="muted">' + esc(P.catLabel(a.category)) + (a.shortDescription ? " · " + esc(a.shortDescription) : "") + "</span></div></li>";
  }
  function drawProfile(handle) {
    var root = $("#profile-root");
    if (!root) return;
    if (st.profKey !== handle) {
      st.profKey = handle; st.prof = undefined; var seq = ++st.profSeq;
      root.innerHTML = '<p class="muted" role="status">' + esc(t("prof.loading")) + "</p>";
      api("GET", "/api/profiles/" + encodeURIComponent(handle)).then(function (r) {
        if (seq !== st.profSeq) return;
        st.prof = r.status === 200 && r.data && r.data.profile ? r.data.profile : null;
        if (curView === "profile") drawProfile(handle);
      }).catch(function () { if (seq === st.profSeq) { st.prof = null; if (curView === "profile") drawProfile(handle); } });
      return;
    }
    if (st.prof === undefined) return;
    if (st.prof === null) {
      root.innerHTML = '<div class="empty"><h2>' + esc(t("prof.not_found_title")) + "</h2><p>" + esc(t("prof.not_found")) + '</p><a class="btn btn--primary" href="#/home">' + esc(t("prof.back")) + "</a></div>";
      revealPanels(root); return;
    }
    var p = st.prof, html = '<section class="panel"><h2>' + esc(p.displayName) + "</h2>" +
      '<p class="muted">' + esc(t("prof.handle_label", { handle: p.handle })) + "</p>" +
      (p.developerVerified ? '<p><span class="coll__tag">' + esc(t("prof.dev_verified")) + "</span></p>" : "") +
      (typeof p.joined === "string" && p.joined ? '<p class="muted">' + esc(t("prof.joined", { date: I.formatDate(p.joined) })) + "</p>" : "") + "</section>";
    if (typeof p.bio === "string") html += '<section class="panel"><h2>' + esc(t("prof.bio")) + '</h2><p class="prose-pre">' + (p.bio ? esc(p.bio) : '<span class="muted">' + esc(t("prof.no_bio")) + "</span>") + "</p></section>";
    if (Array.isArray(p.apps)) html += '<section class="panel"><h2>' + esc(t("prof.apps")) + "</h2>" + (p.apps.length ? '<ul class="coll__items coll__items--apps">' + p.apps.map(appRow).join("") + "</ul>" : '<p class="muted">' + esc(t("prof.no_apps")) + "</p>") + "</section>";
    if (Array.isArray(p.reviews)) html += '<section class="panel"><h2>' + esc(t("prof.reviews")) + "</h2>" + (p.reviews.length ? '<ul class="coll__items coll__items--reviews">' + p.reviews.map(function (r) {
      return '<li><div class="prof__app"><a class="link" href="#/app/' + encodeURIComponent(r.slug) + '">' + esc(r.name) + '</a><span><span aria-hidden="true">★ </span>' + esc(t("prof.rating", { rating: r.rating })) + ' <span class="muted">· ' + esc(I.formatDate(String(r.createdAt).slice(0, 10))) + "</span></span>" + (r.body ? '<span class="prose-pre">' + esc(r.body) + "</span>" : "") + "</div></li>";
    }).join("") + "</ul>" : '<p class="muted">' + esc(t("prof.no_reviews")) + "</p>") + "</section>";
    if (Array.isArray(p.collections)) html += '<section class="panel"><h2>' + esc(t("prof.collections")) + "</h2>" + (p.collections.length ? p.collections.map(function (c) {
      return '<div class="prof__coll"><h3>' + esc(c.name) + "</h3>" + (c.description ? '<p class="muted prose-pre">' + esc(c.description) + "</p>" : "") +
        (c.apps.length ? '<ul class="coll__items coll__items--apps">' + c.apps.map(appRow).join("") + "</ul>" : '<p class="muted">' + esc(t("prof.empty_collection")) + "</p>") + "</div>";
    }).join("") : '<p class="muted">' + esc(t("prof.no_collections")) + "</p>") + "</section>";
    root.innerHTML = html; revealPanels(root);
  }

  /* ---------------- hook ---------------- */
  var prev = window.PITARA_HOOK;
  window.PITARA_HOOK = function (view, arg, query) {
    if (prev) prev(view, arg, query);
    curView = view;
    var u = P.session.user, uid = u ? u.id : null;
    if (uid !== st.uid) { st.uid = uid; st.colls = null; st.appOpen = false; }
    $$("[data-user-only]").forEach(function (el) { el.hidden = !u; });
    if (view !== "profile") { st.profKey = null; st.prof = undefined; st.profSeq++; }
    if (view === "collections") drawCollections();
    else if (view === "profile") drawProfile(String(arg || "").toLowerCase());
    else if (view === "app") appControl(arg);
  };
})();
