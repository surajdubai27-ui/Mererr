/*
 * Accessible language switcher (menu button pattern).
 * Keyboard: Enter/Space/ArrowDown opens · Arrow keys/Home/End move · Enter/Space selects ·
 * Esc closes and returns focus · Tab closes. Works with touch (44px targets).
 */
(function () {
  "use strict";
  var I = window.LUMIO_I18N;
  var GLOBE = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.7 2.8 4 5.8 4 9s-1.3 6.2-4 9c-2.7-2.8-4-5.8-4-9s1.3-6.2 4-9z"/></svg>';
  var CHEVRON = '<svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6"/></svg>';
  var CHECK = '<svg class="icon icon--sm lang__check" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

  function build(host, index) {
    var menuId = "lang-menu-" + index;
    host.innerHTML =
      '<button class="lang__btn" type="button" aria-haspopup="menu" aria-expanded="false" aria-controls="' + menuId + '">' +
      GLOBE + '<span class="lang__current"></span>' + CHEVRON + '</button>' +
      '<ul class="lang__menu" id="' + menuId + '" role="menu" hidden></ul>';

    var btn = host.querySelector(".lang__btn");
    var menu = host.querySelector(".lang__menu");
    var currentLabel = host.querySelector(".lang__current");

    function renderItems() {
      var active = I.getLanguage();
      menu.innerHTML = I.languages().map(function (l) {
        return '<li role="none"><button type="button" role="menuitemradio" class="lang__item" data-lang="' + l.id + '" lang="' + l.htmlLang +
          '" aria-checked="' + (l.id === active) + '" tabindex="-1"><span>' + l.name + '</span>' + CHECK + '</button></li>';
      }).join("");
    }

    function items() { return Array.prototype.slice.call(menu.querySelectorAll(".lang__item")); }

    function sync() {
      var active = I.getLanguage();
      var m = I.getMeta(active) || {};
      currentLabel.textContent = m.name || active;
      btn.setAttribute("aria-label", I.t("lang.button_label", { name: m.name || active }));
      menu.setAttribute("aria-label", I.t("lang.label"));
      renderItems();
    }

    function open(focusIndex) {
      menu.hidden = false;
      btn.setAttribute("aria-expanded", "true");
      var list = items();
      var idx = typeof focusIndex === "number" ? focusIndex : Math.max(0, list.findIndex(function (b) { return b.getAttribute("aria-checked") === "true"; }));
      if (list[idx]) list[idx].focus();
    }

    function close(returnFocus) {
      if (menu.hidden) return;
      menu.hidden = true;
      btn.setAttribute("aria-expanded", "false");
      if (returnFocus) btn.focus();
    }

    function choose(id) {
      I.setLanguage(id);
      close(true);
    }

    btn.addEventListener("click", function () { menu.hidden ? open() : close(false); });
    btn.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); open(e.key === "ArrowUp" ? items().length - 1 : undefined); }
    });

    menu.addEventListener("click", function (e) {
      var b = e.target.closest(".lang__item");
      if (b) choose(b.getAttribute("data-lang"));
    });

    menu.addEventListener("keydown", function (e) {
      var list = items();
      var i = list.indexOf(document.activeElement);
      if (e.key === "ArrowDown") { e.preventDefault(); list[(i + 1) % list.length].focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); list[(i - 1 + list.length) % list.length].focus(); }
      else if (e.key === "Home") { e.preventDefault(); list[0].focus(); }
      else if (e.key === "End") { e.preventDefault(); list[list.length - 1].focus(); }
      else if (e.key === "Escape") { e.preventDefault(); close(true); }
      else if (e.key === "Tab") { close(false); }
    });

    document.addEventListener("click", function (e) { if (!host.contains(e.target)) close(false); });
    I.on(sync);
    sync();
  }

  function init() {
    var hosts = document.querySelectorAll("[data-lang-switcher]");
    for (var i = 0; i < hosts.length; i++) build(hosts[i], i);
  }

  window.LUMIO_SWITCHER = { init: init };
})();
