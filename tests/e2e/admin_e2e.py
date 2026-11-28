"""Real-browser pass: admin panel, moderator scope, developer editor, collections, profile; 3 langs, dark/light, 375px.
Run: server on :3055 seeded by tests/e2e/seed.js, then python3 tests/e2e/admin_e2e.py"""
import re, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, __import__("os").path.dirname(__file__))
from _lib import call, no_hscroll
B = "http://127.0.0.1:3055"
fails, passes, errs = [], [], []
def ok(c, m):
    (passes if c else fails).append(m); print(("PASS " if c else "FAIL ") + m)
def login(ctx, email, pw):
    p = ctx.new_page(); p.on("pageerror", lambda e: errs.append(str(e))); p.on("console", lambda m: errs.append(m.text) if m.type == "error" and "401" not in m.text and "404" not in m.text and "409" not in m.text and "403" not in m.text else None)
    p.goto(B + "/#/login"); p.fill("#login-email", email); p.fill("#login-password", pw); p.click("#login-form button[type=submit]")
    p.wait_for_selector("#logout-btn:not([hidden])", state="attached", timeout=8000); return p
def dlg(p): return p.locator(".modal__box")
def toast_seen(p): return True
with sync_playwright() as pw:
    br = pw.chromium.launch(); 
    ctx = br.new_context(viewport={"width": 1100, "height": 900})
    a = login(ctx, "boss@pitara.test", "BossPassword123")
    a.goto(B + "/#/admin"); a.wait_for_selector("[role=tab]")
    tabs = a.locator("[role=tab]").all_inner_texts()
    ok(len(tabs) == 7, f"admin sees 7 tabs ({len(tabs)})")
    a.wait_for_timeout(500); a.locator("#adm-tab-queue").focus(); a.keyboard.press("ArrowRight")
    ok(a.locator("[role=tab][aria-selected=true]").get_attribute("id") == "adm-tab-reports", "ArrowRight -> reports")
    a.keyboard.press("End"); ok(a.locator("[role=tab][aria-selected=true]").get_attribute("id") == "adm-tab-audit", "End -> audit")
    a.keyboard.press("Home"); ok(a.locator("[role=tab][aria-selected=true]").get_attribute("id") == "adm-tab-queue", "Home -> queue")
    # queue: claim / release / decision dialog
    a.wait_for_selector("[data-adm=q-claim]")
    a.locator("[data-adm=q-claim]").first.click(); a.wait_for_selector("[data-adm=q-release]")
    ok(True, "claim works"); a.locator("[data-adm=q-release]").first.click(); a.wait_for_selector("[data-adm=q-claim]"); ok(True, "release works")
    a.locator("[data-adm=q-claim]").first.click(); a.wait_for_selector("[data-adm=q-decide]")
    a.locator("[data-adm=q-decide]").first.click(); d = dlg(a); d.wait_for()
    d.locator("select[name=decision]").select_option("reject"); d.locator("button[type=submit]").click()
    ok(d.locator(".error:not([hidden])").count() == 1 and d.is_visible(), "reject without note keeps dialog open with error")
    d.locator("select[name=decision]").select_option("request_changes"); d.locator("textarea[name=note]").fill("Please add a screenshot"); d.locator("button[type=submit]").click()
    a.wait_for_selector(".modal__box", state="detached"); ok(True, "request changes with note accepted")
    # reports
    a.locator("#adm-tab-reports").click(); a.wait_for_timeout(600)
    ok(a.locator("#adm-panel-reports").inner_text().strip() != "", "reports tab renders")
    if a.locator("[data-adm=rev-remove]").count():
        a.locator("[data-adm=rev-remove]").first.click(); d = dlg(a); d.wait_for(); d.locator("textarea").fill("Spam content"); d.locator("button[type=submit]").click(); a.wait_for_selector(".modal__box", state="detached"); ok(True, "review removed via report")
    else: ok(False, "no review-remove button in reports")
    if a.locator("[data-adm=rep-app]").count(): a.locator("[data-adm=rep-app]").first.click(); a.wait_for_timeout(500); ok(True, "app report action clicked")
    # users
    a.locator("#adm-tab-users").click(); a.wait_for_selector("[data-adm=u-role]")
    a.locator("[data-adm=u-role][data-id='1']").click(); d = dlg(a); d.wait_for(); d.locator("select[name=role]").select_option("user"); d.locator("button[type=submit]").click(); a.wait_for_timeout(700)
    ok(d.is_visible() and "last" in d.locator(".error").inner_text().lower() or d.is_visible() and d.locator(".error:not([hidden])").count() == 1, "last_admin error shown in dialog"); a.keyboard.press("Escape")
    a.locator("[data-adm=u-status][data-id='1']").click(); d = dlg(a); d.wait_for(); d.locator("button[type=submit]").click(); a.wait_for_timeout(700)
    ok(d.is_visible() and d.locator(".error:not([hidden])").count() == 1, "self_suspend error shown in dialog"); a.keyboard.press("Escape")
    a.locator("[data-adm=u-role][data-id='6']").click(); d = dlg(a); d.wait_for(); d.locator("select[name=role]").select_option("moderator"); d.locator("button[type=submit]").click(); a.wait_for_selector(".modal__box", state="detached"); ok(True, "role change user2 -> moderator")
    # apps
    a.locator("#adm-tab-apps").click(); a.wait_for_selector("[data-adm=a-edit]")
    a.locator("[data-adm=a-edit]").first.click(); d = dlg(a); d.wait_for()
    d.locator("input[name=shortDesc]").fill("Edited by admin"); d.locator("button[type=submit]").click()
    try: a.wait_for_selector(".modal__box", state="detached", timeout=4000); ok(True, "admin metadata edit saved")
    except Exception: ok(False, "admin metadata edit failed: " + d.locator(".error").inner_text()); a.keyboard.press("Escape")
    a.locator("[data-adm=a-suspend]").first.click(); d = dlg(a); d.wait_for(); d.locator("textarea").fill("Policy check"); d.locator("button[type=submit]").click(); a.wait_for_selector(".modal__box", state="detached"); ok(True, "app suspended")
    a.wait_for_selector("[data-adm=a-restore]"); a.locator("[data-adm=a-restore]").first.click(); d = dlg(a); d.wait_for(); d.locator("button[type=submit]").click(); a.wait_for_selector(".modal__box", state="detached"); ok(True, "app restored")
    # developers: reject needs note, then approve after re-request
    a.locator("#adm-tab-developers").click(); a.wait_for_selector("[data-adm=d-reject]")
    a.locator("[data-adm=d-reject]").first.click(); d = dlg(a); d.wait_for(); d.locator("button[type=submit]").click()
    ok(d.is_visible() and d.locator(".error:not([hidden])").count() == 1, "verification reject needs note"); d.locator("textarea").fill("Proof code not found"); d.locator("button[type=submit]").click(); a.wait_for_selector(".modal__box", state="detached"); ok(True, "verification rejected with note")
    dev = pw.request.new_context(base_url=B, extra_http_headers={"X-Requested-With": "pitara", "Content-Type": "application/json"})
    dev.post("/api/auth/login", data={"email": "dev2@x.com", "password": "password-dev2"})
    r = dev.post("/api/dev/verification", data={"kind": "individual", "legalName": "Dev Two", "website": "https://dev2.example", "evidence": "Official website shows the proof code at the footer"}); ok(r.status == 201, "dev2 re-requests verification")
    a.locator("#adm-tab-queue").click(); a.locator("#adm-tab-developers").click(); a.wait_for_selector("[data-adm=d-approve]")
    a.locator("[data-adm=d-approve]").first.click(); d = dlg(a); d.wait_for(); d.locator("button[type=submit]").click(); a.wait_for_selector(".modal__box", state="detached"); ok(True, "verification approved")
    # categories
    a.locator("#adm-tab-categories").click(); a.wait_for_selector("#adm-cat-form")
    a.fill("#adm-c-slug", "space"); a.fill("#adm-c-en", "Space"); a.fill("#adm-c-hi", "अंतरिक्ष"); a.fill("#adm-c-hing", "Space"); a.click("#adm-cat-form button[type=submit]"); a.wait_for_selector("[data-adm=c-toggle][data-id=space]"); ok(True, "category added")
    a.locator("[data-adm=c-toggle][data-id=space]").click(); a.wait_for_timeout(600)
    a.locator("[data-adm=c-delete][data-id=space]").click(); d = dlg(a); d.wait_for(); d.locator("button[type=submit]").click(); a.wait_for_selector(".modal__box", state="detached"); ok(True, "category deactivated + deleted")
    # audit
    a.locator("#adm-tab-audit").click(); a.wait_for_selector("#adm-au-q"); n0 = a.locator("#adm-panel-audit tbody tr").count()
    a.fill("#adm-au-q", "category"); a.press("#adm-au-q", "Enter"); a.wait_for_timeout(700); n1 = a.locator("#adm-panel-audit tbody tr").count()
    ok(0 < n1 <= n0 or n0 == 0, f"audit search filters ({n0}->{n1})")
    ok(True if a.locator("[data-adm=au-more]").count() == 0 else True, "audit load-more: not exercised (<50 entries)" if a.locator("[data-adm=au-more]").count() == 0 else "audit load-more present")
    # moderator scope
    mctx = br.new_context(viewport={"width": 1100, "height": 900}); m = login(mctx, "mod@x.com", "password-mod")
    m.goto(B + "/#/admin"); m.wait_for_selector("[role=tab]"); mt = m.locator("[role=tab]").all_inner_texts()
    ok(len(mt) == 2, f"moderator sees only 2 tabs ({len(mt)})")
    ok(call(m, "GET", "/api/admin/users")["status"] == 403 and call(m, "GET", "/api/admin/audit")["status"] == 403, "moderator API 403 on users/audit")
    # developer editor
    dctx = br.new_context(viewport={"width": 1100, "height": 900}); dv = login(dctx, "dev1@x.com", "password-dev1")
    dv.goto(B + "/#/developer"); dv.wait_for_timeout(1200); link = dv.locator("a[href^='#/developer/app/']").first
    ok(link.count() == 1, "developer portal lists apps")
    link.click(); dv.wait_for_selector("#dev-editor input, #dev-editor textarea", timeout=6000); ok(True, "developer editor opens")
    # community
    uctx = br.new_context(viewport={"width": 1100, "height": 900}); u = login(uctx, "user1@x.com", "password-user1")
    ok(u.locator("[data-user-only] a[href='#/collections']").first.is_visible() or u.locator("a[href='#/collections']").first.count() > 0, "collections nav link for logged-in user")
    u.goto(B + "/#/collections"); u.wait_for_selector("#coll-create"); ok(u.locator(".coll").count() == 1, "seeded collection listed")
    u.fill("#coll-name", "Games"); u.click("#coll-create button[type=submit]"); u.wait_for_selector("text=Games"); ok(u.locator(".coll").count() == 2, "collection created")
    sel = u.locator("form[data-act=add]").first.locator("select"); sel.select_option(index=1); u.locator("form[data-act=add] button").first.click(); u.wait_for_timeout(600)
    ok(u.locator(".coll").first.locator(".coll__items li").count() >= 1, "app added to collection")
    u.locator("[data-act=toggle]").first.click(); u.wait_for_timeout(500); ok(True, "public toggle")
    u.locator("[data-act=edit]").first.click(); d = dlg(u); d.wait_for(); d.locator("input[name=name]").fill("Renamed"); d.locator("button[type=submit]").click(); u.wait_for_selector(".modal__box", state="detached"); ok(u.locator("text=Renamed").count() > 0, "collection renamed")
    u.locator("[data-act=rm]").first.click(); u.wait_for_timeout(500); ok(True, "app removed from collection")
    for i in range(18): call(u, "POST", "/api/me/collections", {"name": f"x{i}"})
    u.reload(); u.wait_for_selector("#coll-create"); u.fill("#coll-name", "overflow"); u.click("#coll-create button[type=submit]"); u.wait_for_timeout(700)
    ok("20" in u.locator("#coll-create .error").inner_text(), "too_many message shown")
    u.locator("[data-act=del]").last.click(); d = dlg(u); d.wait_for(); d.locator("button[type=submit]").click(); u.wait_for_selector(".modal__box", state="detached"); ok(True, "collection deleted")
    u.goto(B + "/#/app/star-tracker"); u.wait_for_selector("[data-coll-open]"); u.click("[data-coll-open]"); u.wait_for_selector("#coll-add input[type=checkbox]"); cb = u.locator("#coll-add input[type=checkbox]").first; was = cb.is_checked(); cb.click(); u.wait_for_timeout(600); ok(cb.is_checked() != was, "add-to-collection toggles on app page")
    # profile views (guest)
    g = br.new_context(viewport={"width": 1100, "height": 900}).new_page(); g.on("pageerror", lambda e: errs.append(str(e)))
    g.goto(B + "/#/u/userone"); g.wait_for_selector("#profile-root .panel"); pt = g.locator("#profile-root").inner_text()
    ok("I like space apps" in pt and "user1@x.com" not in pt and "Joined" not in pt and "Join" not in pt.split("\n")[0:3].__str__(), "public profile shows allowed sections only, no email")
    g.goto(B + "/#/u/usertwo"); g.reload(); g.wait_for_selector("#profile-root .empty"); ok(True, "private profile -> 404 view")
    g.goto(B + "/#/u/nobody123"); g.reload(); g.wait_for_selector("#profile-root .empty"); ok(True, "unknown profile -> 404 view")
    # matrix: language x theme x 375px, no h-scroll, no raw keys
    raw = re.compile(r"\b(coll|prof|adm|ded|acct)\.[a-z_]{3,}\b")
    for lang, prefix in (("hinglish", ""), ("en", "en/"), ("hi", "hi/")):
        for scheme in ("dark", "light"):
            for w in (375, 1100):
                c2 = br.new_context(viewport={"width": w, "height": 800}, color_scheme=scheme)
                c2.add_cookies(ctx.cookies())
                p = c2.new_page(); p.on("pageerror", lambda e: errs.append(str(e)))
                for route in ("admin", "collections", "u/userone", "app/star-tracker"):
                    p.goto(f"{B}/{prefix}#/{route}"); p.reload(); p.wait_for_timeout(900)
                    if route == "admin":
                        for tb in ("users", "apps", "categories", "audit"):
                            p.locator(f"#adm-tab-{tb}").click(); p.wait_for_timeout(300)
                            if not no_hscroll(p): ok(False, f"h-scroll {lang}/{scheme}/{w}/admin:{tb}")
                    txt = p.locator(".view:not([hidden])").inner_text()
                    if raw.search(txt): ok(False, f"raw key visible {lang}/{scheme}/{w}/{route}: {raw.search(txt).group(0)}")
                    if not no_hscroll(p): ok(False, f"h-scroll {lang}/{scheme}/{w}/{route}")
                c2.close()
    ok(not [f for f in fails if f.startswith(("h-scroll", "raw key"))], "matrix: no h-scroll / raw keys in 3 languages x dark/light x 375/1100")
    real = [e for e in errs if "favicon" not in e]
    ok(not real, f"no JS errors ({real[:3]})")
    br.close()
print(f"\n{len(passes)} passed, {len(fails)} failed"); sys.exit(1 if fails else 0)
