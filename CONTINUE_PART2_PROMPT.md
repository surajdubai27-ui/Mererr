PITARA — CONTINUE PART 2 (second half, remaining work). Then stop.

Attached: latest Pitara ZIP. Read DEVELOPMENT_STATUS.md, then this prompt. Same rules as before: preserve what works; no new dependencies; never fake functionality; do not weaken server permissions; 3 languages (`node tools/check-locales.js` = 0 errors; Hinglish in Roman script, Hindi in real Devanagari); dark/light; 375px + keyboard; `npm test` green; update DEVELOPMENT_STATUS.md and README.md. After JS/HTML changes run `node tools/build.js` (server serves dist/).

ALREADY DONE (do not rebuild):
- Developer app editor `js/dev-editor.js` (#/developer/app/<id>): metadata, icon/screenshots (errors, reorder), releases table with stage badges + actions, feedback history, takedown banner. Quick-upload form: shortDesc, tags, features, save-as-draft, email_unverified + resend.
- `js/modal.js`: `PITARA_UI.ask({title,text,fields,confirm,danger,run})` accessible dialog. Use it for ALL admin dialogs (no window.prompt anywhere).
- Categories from /api/categories (`PITARA.catLabel`, `PITARA.cats`, `PITARA.reloadCategories`).
- Reviews UI in app.js (edit/delete/report modals, "edited", reviewer link to #/u/<handle>, review_removed message).
- Router: views dev-app, collections, profile (#/u/<handle>) exist in index.html (empty containers #collections-root, #profile-root). CSS for tabs (.tabs/.tab/.tabpanel), modal, stage badges, media grid is in css/styles.css. Locale sections ui, ded, rv exist; coll.title and prof.title exist.
- Old admin rendering and handlers were REMOVED from app.js, so the admin page is currently EMPTY until step 1 below is done.
- Stubs: js/admin-panel.js and js/community.js are empty IIFEs (already loaded by index.html).

STEP 1 — js/admin-panel.js (hook via `var prev = window.PITARA_HOOK; window.PITARA_HOOK = function(v,a,q){ if(prev) prev(v,a,q); ... }`; render into #admin-main, replace its old static HTML with #admin-panel; keep #admin-gate messages; stats from /api/admin/analytics). Accessible tabs (role=tablist/tab/tabpanel, arrow keys, Home/End). Moderators see only Queue and Reports; admins see all.
- Queue: GET /api/admin/submissions; claim/release; detail view (GET /api/admin/versions/:id: app info, icon/screenshots via /api/media/<id>, events incl. internal notes); modal for approve / request_changes / reject + note (note required unless approve); internal note modal; admin-only publish/unpublish(reason). Keep Studio approvals (GET /api/admin/studio, POST /api/admin/studio/:id/review) inside this tab.
- Reports: /api/admin/reports (PATCH status resolved|dismissed) + /api/admin/review-reports (PATCH) + remove review (modal reason, POST /api/admin/reviews/:id/remove).
- Users (admin): search/role/status, role change, suspend; show errors last_admin, self_suspend.
- Apps (admin): list, edit metadata, publish/unpublish per release (reason), suspend/restore (reason), verified badge, remove (reason, DELETE with body).
- Developers (admin): /api/admin/verifications (evidence + proofCode), decision approve/reject (+note, reject needs note), revoke badge via PATCH /api/admin/developers/:id.
- Categories (admin): list, add with 3 labels, deactivate/activate, delete (errors in_use, builtin, last_category); call PITARA.reloadCategories() after changes.
- Audit (admin): search + "load more" (before=<last id>).
- Add `adm.*` locale keys in 3 languages (generate from one table so parity holds).

STEP 2 — js/community.js: Collections page #/collections (create/rename/public toggle/delete, add/remove apps; /api/me/collections*, PUT/DELETE /api/me/collections/:id/items/:slug; limits 20 collections / 100 apps → too_many), "add to collection" on the app page, public profile #/u/<handle> (GET /api/profiles/:handle; show only sections the API returns; 404 view otherwise; email never shown). Add a nav link to #/collections for logged-in users. Remember: add class "in" to .panel elements after inserting HTML dynamically.

STEP 3 — tests/admin.test.js (use tests/_helpers.js and the createApp pattern from tests/part2.test.js):
- permission matrix: moderator gets 403 on users, audit, categories, verifications, publish, unpublish, admin app PATCH/DELETE; admin passes; last-admin lock; self-suspend 409;
- categories: create, use on an app, deactivate, delete refused when in use or built-in;
- developer verification: request, pending_exists, admin approve → badge + notification, reject needs note, developer cannot self-verify;
- admin metadata edit, takedown, remove;
- reviews: edit, delete, report (own → 403, duplicate → 409), moderator remove (rating recalculated, reviewer notified, cannot re-add);
- profiles/privacy: private by default, per-section flags, email never exposed, suspended hidden; collections limits.
Then Playwright smoke test (python3 + chromium work in this environment; helpers in tests/e2e/_lib.py): login, developer editor, admin tabs as admin and as moderator, 3 languages, dark/light (emulate prefers-color-scheme), 375px (no horizontal page scroll). Fix the bugs found.

STEP 4 — update DEVELOPMENT_STATUS.md + README.md; report complete / pending / needs my credentials (SMTP_*). Then WRITE THE PART 3 PROMPT listing everything Part 2 completed.

PART 3 (do NOT start): dynamic homepage sections from the DB; discovery (sort, tag filter, platform + Android-version filter, developer search, pagination, share button); event-based analytics with trend charts (real events only, privacy respected); rule-based recommendations with user control; Modding Studio dashboard; full test pass (3 languages, mobile, Android Chrome APK download); deployment hardening docs (upload scanning hook, object-storage option); final security review.
