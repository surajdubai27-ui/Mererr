"""Extra real-browser checks: audit load-more, Studio approvals in the queue, developer editor flow (icon, screenshot, withdraw/resubmit)."""
import sys, os, tempfile
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(__file__))
from _lib import call, png
B = "http://127.0.0.1:3055"; fails = []; errs = []
def ok(c, m):
    print(("PASS " if c else "FAIL ") + m); (None if c else fails.append(m))
def login(ctx, e, pw):
    p = ctx.new_page(); p.on("pageerror", lambda x: errs.append(str(x)))
    p.goto(B + "/#/login"); p.fill("#login-email", e); p.fill("#login-password", pw); p.click("#login-form button[type=submit]")
    p.wait_for_selector("#logout-btn:not([hidden])", state="attached", timeout=8000); return p
with sync_playwright() as pw:
    br = pw.chromium.launch(); W = {"width": 1100, "height": 900}
    a = login(br.new_context(viewport=W), "boss@pitara.test", "BossPassword123")
    # 1) audit load-more
    for i in range(30):
        call(a, "POST", "/api/admin/categories", {"slug": f"c{i}x", "labelEn": f"C{i}", "labelHi": f"C{i}", "labelHinglish": f"C{i}"}); call(a, "DELETE", f"/api/admin/categories/c{i}x")
    a.goto(B + "/#/admin"); a.wait_for_selector("[role=tab]"); a.locator("#adm-tab-audit").click(); a.wait_for_selector("[data-adm=au-more]")
    n0 = a.locator("#adm-panel-audit tbody tr").count(); a.click("[data-adm=au-more]"); a.wait_for_timeout(800)
    n1 = a.locator("#adm-panel-audit tbody tr").count(); ok(n1 > n0, f"audit load more adds rows ({n0}->{n1})")
    # 2) studio approvals
    u = login(br.new_context(viewport=W), "user1@x.com", "password-user1")
    r = call(u, "POST", "/api/studio/videos", {"title": "My first mod video", "category": call(u, "GET", "/api/studio/videos")["data"].get("categories", ["mods"])[0] if False else "mods", "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"})
    if r["status"] != 201:
        cats = r["data"]; print("studio post:", r)
    ok(r["status"] == 201 and r["data"].get("status") == "pending", f"user studio video pending ({r['status']})")
    a.locator("#adm-tab-queue").click(); a.reload(); a.wait_for_selector("[role=tab]"); a.wait_for_selector("[data-adm=s-approve]", timeout=6000); ok(True, "studio item shown in queue")
    a.click("[data-adm=s-approve]"); a.wait_for_timeout(800)
    vids = call(u, "GET", "/api/studio/videos")["data"].get("videos", []); ok(any(v.get("title") == "My first mod video" for v in vids), "approved studio video is public")
    # 3) developer editor flow
    d = login(br.new_context(viewport=W), "dev1@x.com", "password-dev1")
    d.goto(B + "/#/developer"); d.wait_for_timeout(1000)
    d.locator("a[href^='#/developer/app/']").nth(1).click(); d.wait_for_selector("#ed-versions")
    d.wait_for_timeout(600)
    if d.locator("[data-ed=v-withdraw]").count():
        d.locator("[data-ed=v-withdraw]").first.click(); d.wait_for_selector("[data-ed=v-submit]", timeout=6000); ok(True, "version withdrawn")
        d.locator("[data-ed=v-submit]").first.click(); d.wait_for_selector("[data-ed=v-withdraw]", timeout=6000); ok(True, "version resubmitted")
    else: ok(False, "no withdraw button for submitted version")
    tmp = tempfile.mkdtemp(); ip = os.path.join(tmp, "icon.png"); open(ip, "wb").write(png(512, 512)); sp = os.path.join(tmp, "shot.png"); open(sp, "wb").write(png(720, 1280))
    d.set_input_files("#ed-icon-file", ip); d.wait_for_timeout(1500)
    ok(d.locator("#ed-media img").count() >= 1, "icon uploaded and shown")
    d.set_input_files("#ed-shot-file", sp); d.wait_for_timeout(1500)
    ok(d.locator("#ed-media img").count() >= 2, "screenshot uploaded and shown")
    if d.locator("[data-ed=del-media]").count():
        c0 = d.locator("#ed-media img").count(); d.locator("[data-ed=del-media]").last.click()
        try:
            dd = d.locator(".modal__box"); dd.wait_for(timeout=2000); dd.locator("button[type=submit]").click()
        except Exception: pass
        d.wait_for_timeout(1000); ok(d.locator("#ed-media img").count() < c0, "media delete works")
    d.fill("#ed-desc", "Updated description from the browser test, long enough."); d.click("#ed-meta button[type=submit]"); d.wait_for_timeout(1000)
    ok(d.locator("#ed-meta [aria-invalid=true]").count() == 0, "metadata save has no validation error")
    ok(not errs, f"no JS errors {errs[:2]}")
    br.close()
print("FAILED" if fails else "ALL PASSED", len(fails)); sys.exit(1 if fails else 0)
