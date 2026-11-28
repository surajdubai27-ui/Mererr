"""Part 3 browser pass: home sections, curation, discover filters, share, events, analytics, recommendations controls, studio dashboard, 3 langs x dark/light x 375px."""
import sys, os, re
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(__file__))
from _lib import call, no_hscroll
B = "http://127.0.0.1:3055"; fails = []; errs = []
def ok(c, m):
    print(("PASS " if c else "FAIL ") + m); (None if c else fails.append(m))
def login(ctx, e, pw):
    p = ctx.new_page(); p.on("pageerror", lambda x: errs.append(str(x)))
    p.goto(B + "/#/login"); p.fill("#login-email", e); p.fill("#login-password", pw); p.click("#login-form button[type=submit]")
    p.wait_for_selector("#logout-btn:not([hidden])", state="attached", timeout=8000); return p
with sync_playwright() as pw:
    br = pw.chromium.launch(); W = {"width": 1100, "height": 900}
    g = br.new_context(viewport=W, permissions=["clipboard-read", "clipboard-write"]).new_page(); g.on("pageerror", lambda x: errs.append(str(x)))
    g.goto(B + "/"); g.wait_for_selector("#home-sections .hs")
    ok(g.locator("#hs-recent").count() == 1 and g.locator("#hs-categories").count() == 1, "guest home shows recent + popular categories")
    ok(g.locator("#hs-featured").count() == 0 and g.locator("#hs-picks").count() == 0, "empty sections (featured, picks) are hidden")
    ok(g.locator("#hs-recommended").count() == 0, "no recommendations for guests")
    # curation as admin
    actx = br.new_context(viewport=W); a = login(actx, "boss@pitara.test", "BossPassword123")
    a.goto(B + "/#/analytics"); a.wait_for_selector("#ana-cur [data-cur=featured]")
    a.locator("#ana-cur [data-cur=featured]").first.check(); a.wait_for_timeout(600)
    a.locator("#ana-cur [data-cur=pick]").first.check(); a.wait_for_timeout(600)
    a.locator("#ana-cur [data-cur=dev]").first.check(); a.wait_for_timeout(600)
    g.reload(); g.wait_for_selector("#home-sections .hs")
    ok(g.locator("#hs-featured").count() == 1 and g.locator("#hs-picks").count() == 1 and g.locator("#hs-developers").count() == 1, "curation shows featured / picks / developers on home")
    # view event + share
    g.goto(B + "/#/app/star-tracker"); g.wait_for_selector("[data-share]"); g.wait_for_timeout(800)
    g.click("[data-share]"); g.wait_for_timeout(600); ok(g.evaluate("navigator.clipboard.readText()").endswith("#/app/star-tracker"), "share copies the app link")
    t = call(a, "GET", "/api/admin/analytics/trends?days=7")["data"]; ok(t["totals"]["views"] >= 1 and t["totals"]["shares"] >= 1, f"view + share events recorded ({t['totals']})")
    a.goto(B + "/#/analytics"); a.wait_for_selector("#ana-data svg"); ok(a.locator("#ana-data svg").count() == 3, "admin analytics draws 3 trend charts")
    a.select_option("#ana-scope", "site"); a.wait_for_timeout(600); a.select_option("#ana-days", "7"); a.wait_for_timeout(600); ok(a.locator("#ana-data svg").count() == 3, "scope + period switch works")
    a.check("#ana-optout"); ok(a.evaluate("localStorage.getItem('pitara.noanalytics')") == "1", "opt-out stored")
    # discover
    g.goto(B + "/#/discover"); g.wait_for_selector("#disc-list li"); n0 = g.locator("#disc-list li").count(); ok(n0 == 2, f"discover lists public apps ({n0})")
    g.select_option("#d-sort", "name"); g.wait_for_timeout(500); ok("sort=name" in g.url, "sort in URL")
    g.select_option("#d-cat", "education"); g.wait_for_timeout(700); ok(g.locator("#disc-list li").count() == 1, "category filter")
    g.select_option("#d-sdk", "30"); g.select_option("#d-platform", "android"); g.fill("#d-dev", "dev2"); g.press("#d-dev", "Enter"); g.wait_for_timeout(800)
    ok(g.locator("#disc-list li").count() == 1 and "minSdk=30" in g.url and "dev=dev2" in g.url, "all filters together")
    g.reload(); g.wait_for_selector("#disc-list li"); ok(g.input_value("#d-dev") == "dev2" and g.locator("#disc-list li").count() == 1, "filters survive reload (shareable URL)")
    g.click("#d-reset"); g.wait_for_timeout(700); ok(g.locator("#disc-list li").count() == 2, "reset filters")
    g.fill("#d-q", "zzzz"); g.press("#d-q", "Enter"); g.wait_for_timeout(700); ok("disc" in g.locator("#disc-status").inner_text().lower() or g.locator("#disc-list li").count() == 0, "no results state")
    # roles on analytics
    uctx = br.new_context(viewport=W); u = login(uctx, "user1@x.com", "password-user1")
    u.goto(B + "/#/analytics"); u.wait_for_selector("#analytics-root .empty"); ok(u.locator("#ana-data").count() == 0, "plain user gets no analytics")
    dctx = br.new_context(viewport=W); d = login(dctx, "dev1@x.com", "password-dev1")
    d.goto(B + "/#/analytics"); d.wait_for_selector("#ana-data svg"); ok(d.locator("#ana-cur").count() == 0 and d.locator("#ana-scope").count() == 0, "developer sees only own analytics, no curation")
    # recommendation controls + studio dashboard (user1)
    u.goto(B + "/"); u.wait_for_selector("[data-hs=rec-off]"); u.click("[data-hs=rec-off]"); u.wait_for_selector("[data-hs=rec-on]"); ok(True, "recommendations can be turned off")
    u.click("[data-hs=rec-on]"); u.wait_for_selector("[data-hs=rec-off]"); ok(True, "recommendations can be turned on")
    call(u, "POST", "/api/studio/videos", {"title": "Dash test video", "category": "mods", "url": "https://www.youtube.com/watch?v=abcdefghijk"})
    u.goto(B + "/#/studio"); u.wait_for_selector("#studio-mine li"); ok("Dash test video" in u.locator("#studio-mine").inner_text(), "studio dashboard lists my submission")
    # matrix
    raw = re.compile(r"\b(hs|disc|ana|sdash|coll|prof|adm)\.[a-z_]{3,}\b")
    for lang, prefix in (("hinglish", ""), ("en", "en/"), ("hi", "hi/")):
        for scheme in ("dark", "light"):
            for w in (375, 1100):
                c2 = br.new_context(viewport={"width": w, "height": 800}, color_scheme=scheme); c2.add_cookies(actx.cookies()); p = c2.new_page(); p.on("pageerror", lambda x: errs.append(str(x)))
                for route in ("", "discover/cat=tools&sort=rating", "analytics", "app/star-tracker", "studio"):
                    p.goto(f"{B}/{prefix}#/{route}"); p.reload(); p.wait_for_timeout(900)
                    txt = p.locator(".view:not([hidden])").inner_text()
                    if raw.search(txt): ok(False, f"raw key {lang}/{scheme}/{w}/{route}: {raw.search(txt).group(0)}")
                    if not no_hscroll(p): ok(False, f"h-scroll {lang}/{scheme}/{w}/{route}")
                c2.close()
    ok(not [f for f in fails if f.startswith(("h-scroll", "raw key"))], "matrix: no h-scroll / raw keys (3 langs x dark/light x 375/1100)")
    ok(not [e for e in errs if "favicon" not in e], f"no JS errors {errs[:2]}")
    br.close()
print("FAILED" if fails else "ALL PASSED", len(fails)); sys.exit(1 if fails else 0)
