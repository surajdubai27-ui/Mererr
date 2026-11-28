/*
 * Pitara dialog helper (replaces window.prompt / confirm). Accessible: role="dialog", aria-modal, focus trap,
 * Esc closes, focus returns to the opener, background scroll locked.
 * PITARA_UI.ask({ title, text, fields:[{name,type,label,required,minLength,maxLength,options,value,hint}], confirm, danger, run })
 *   -> Promise<boolean>. run(values) may return a Promise<{ ok:true } | { ok:false, error:"locale.key" }>; on failure the dialog stays open.
 */
(function () {
  "use strict";
  var P = window.PITARA;
  if (!P) return;
  var t = P.t, esc = P.esc, seq = 0, openCount = 0;

  function ask(o) {
    return new Promise(function (resolve) {
      var root = document.getElementById("modal-root"), opener = document.activeElement, id = "dlg" + (++seq);
      var fields = (o.fields || []).map(function (f, i) {
        var fid = id + "-f" + i, lab = '<label for="' + fid + '">' + esc(t(f.label)) + (f.required ? " *" : "") + "</label>", ctl;
        if (f.type === "select") ctl = '<select id="' + fid + '" name="' + esc(f.name) + '">' + f.options.map(function (op) { return '<option value="' + esc(op.value) + '"' + (String(op.value) === String(f.value) ? " selected" : "") + ">" + esc(op.label) + "</option>"; }).join("") + "</select>";
        else if (f.type === "textarea") ctl = '<textarea id="' + fid + '" name="' + esc(f.name) + '" rows="4" maxlength="' + (f.maxLength || 500) + '">' + esc(f.value || "") + "</textarea>";
        else ctl = '<input id="' + fid + '" name="' + esc(f.name) + '" type="text" maxlength="' + (f.maxLength || 200) + '" value="' + esc(f.value || "") + '">';
        return '<div class="field">' + lab + ctl + (f.hint ? '<p class="hint">' + esc(t(f.hint)) + "</p>" : "") + "</div>";
      }).join("");
      var wrap = document.createElement("div");
      wrap.className = "modal";
      wrap.innerHTML = '<div class="modal__box" role="dialog" aria-modal="true" aria-labelledby="' + id + '-t"' + (o.text ? ' aria-describedby="' + id + '-d"' : "") + ">" +
        '<h2 id="' + id + '-t">' + esc(typeof o.title === "string" && o.title.indexOf(".") > 0 && !/\s/.test(o.title) ? t(o.title, o.params) : o.title) + "</h2>" +
        (o.text ? '<p id="' + id + '-d">' + esc(o.text) + "</p>" : "") +
        '<form class="form" novalidate>' + fields + '<p class="error" role="alert" hidden></p>' +
        '<div class="row-actions modal__actions"><button type="button" class="btn btn--ghost" data-m="cancel">' + esc(t("ui.cancel")) + '</button>' +
        '<button type="submit" class="btn ' + (o.danger ? "btn--danger" : "btn--primary") + '">' + esc(t(o.confirm || "ui.confirm")) + "</button></div></form></div>";
      root.appendChild(wrap);
      document.body.classList.add("modal-open"); openCount++;
      var box = wrap.firstChild, form = box.querySelector("form"), err = box.querySelector(".error"), submit = box.querySelector("[type=submit]"), closed = false;
      function showErr(key) { err.hidden = !key; err.textContent = key ? t(key) : ""; }
      function close(val) {
        if (closed) return; closed = true;
        document.removeEventListener("keydown", onKey, true);
        root.removeChild(wrap); if (--openCount <= 0) document.body.classList.remove("modal-open");
        if (opener && opener.focus && document.contains(opener)) opener.focus();
        resolve(val);
      }
      function focusables() { return Array.prototype.slice.call(box.querySelectorAll("button, input, select, textarea, a[href]")).filter(function (x) { return !x.disabled; }); }
      function onKey(e) {
        if (e.key === "Escape") { e.stopPropagation(); close(false); return; }
        if (e.key !== "Tab") return;
        var f = focusables(); if (!f.length) return;
        var first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
      document.addEventListener("keydown", onKey, true);
      wrap.addEventListener("mousedown", function (e) { if (e.target === wrap) close(false); });
      box.querySelector("[data-m=cancel]").addEventListener("click", function () { close(false); });
      form.addEventListener("submit", function (e) {
        e.preventDefault(); showErr(null);
        var values = {}, bad = null;
        (o.fields || []).forEach(function (f, i) {
          var el = form.elements[f.name], v = (el.value || "").trim(); values[f.name] = v;
          el.removeAttribute("aria-invalid");
          if (!bad && ((f.required && !v) || (f.minLength && v.length < f.minLength))) { bad = el; }
        });
        if (bad) { bad.setAttribute("aria-invalid", "true"); showErr("validation.required"); bad.focus(); return; }
        if (!o.run) { close(true, values); return; }
        submit.disabled = true;
        Promise.resolve(o.run(values)).then(function (r) {
          submit.disabled = false;
          if (r && r.ok === false) showErr(r.error || "auth.server_error"); else close(true);
        }).catch(function () { submit.disabled = false; showErr("errors.network"); });
      });
      var firstCtl = box.querySelector("input, select, textarea") || submit;
      firstCtl.focus();
    });
  }
  window.PITARA_UI = { ask: ask };
})();
