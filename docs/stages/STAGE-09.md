# Stage 9 — Chatbot & scripts

**Status:** ✅ green · **Branch:** `stage/09-scripts` → merged to `develop` · **Tag:** `v0.9.0`

As you asked, there's no built-in chatbot. This stage adds a place in the admin where a
Super Admin can paste a chatbot script, plus analytics and other scripts, and choose where
each one runs (the brief, §8).

## What was built

### Admin › Settings › Chatbot & scripts (`/admin/settings/scripts`)

- **Add, edit, switch on and off, and delete scripts.** Paste the snippet exactly as the
  provider gives it. This works for Tawk.to, Crisp, Tidio, Intercom, WhatsApp buttons, Google
  Analytics 4, Tag Manager, Meta Pixel and similar.
- **Type:** chatbot, analytics/pixel, or other.
- **Position:** header (`<head>`) or end of page.
- **Where it runs, per script:** public website, customer dashboard, admin panel (off by
  default), and, for the chatbot only, the mobile app's chat page.
- **Allowed domains:** extra addresses a script connects to (for example `wss://*.tawk.to`).
  Files the snippet loads directly are allowed automatically.
- **Chat in the mobile app:** the app's chat button opens either your own chat page address
  or our hosted `/chat-widget` page running the chatbot. `GET /bootstrap` returns the address
  as `chat.url` for the Stage 13 app.
- **Blocked recently:** what visitors' browsers refused to load in the last 30 days, so you
  can see which domain a widget still needs.

### Safety

- **Never on sensitive pages:**
  - sign-in, sign-up, verification and password reset;
  - buying and the PIN step;
  - wallet and adding money;
  - scheduled purchases;
  - receipts, which show electricity tokens and PINs;
  - security settings and identity verification;
  - admin customer and transaction details.

  The server doesn't put scripts on these pages, and their security policy has no room for
  them. A script can't be unloaded once it runs, so moving into one of these pages from a
  page with scripts loads a fresh page.

- **A strict security policy (CSP) on every page.** The policy allows only that page's
  scripts:
  - inline code by its SHA-256 fingerprint, so only the exact saved code runs;
  - external files by their address;
  - plus the allowed domains.

  There's no `unsafe-inline`, no `unsafe-eval` and no wildcards.

- **Checks when saving.** The server refuses:
  - text pasted without its `<script>` tags;
  - unclosed tags;
  - whole pages;
  - `http://` files;
  - `onload="…"` style handlers and `javascript:` links, which the policy would block anyway.
- **Super Admin only.** The permission was taken away from Admin and Content Manager, and it
  can't be given to any other role.
- **Audit log:** every change is recorded with before and after. That covers add, edit,
  switch on/off, delete, the chat page address, and clearing the blocked list.
- **Blocked-load reports:** browsers report blocked loads to `/api/v1/csp-report`. Only the
  blocked address's origin and the page path are kept (no query strings). Reports are rate
  limited, browser-extension noise is ignored, and they're capped at 500 rows.

### Also changed

- **Floating chat button on the public site:**
  - It hides when a chatbot widget is on the page, since the widget brings its own button.
  - Otherwise it opens the chat page address if one is set.
  - Otherwise it opens Contact, as before.
- **Old placeholders removed:** the empty "Live chat" integration and the "Live chat" feature
  switch were placeholders for this stage. A migration takes them out.

## Results

| Check                                      | Result                                          |
| ------------------------------------------ | ----------------------------------------------- |
| Lint (`eslint --max-warnings=0`), Prettier | ✅                                              |
| Unit (shared / api / web)                  | ✅ 26 / 71 / 35                                 |
| Integration (MySQL `nine_test`)            | ✅ 149, every admin write audited and exercised |
| E2E (Playwright, 1440 / 768 / 390)         | ✅ 188 passed, 7 skipped (one screen size only) |
| Production bundle has no dev pages         | ✅                                              |

**New end-to-end test** (`tests/e2e/scripts.spec.js`, desktop only, because scripts are
site-wide). A Super Admin pastes a chatbot in the admin screen, and a broken snippet is
refused first. Then:

1. It runs on the public site with nothing blocked, and our own chat button steps aside.
2. It's absent on sign-in.
3. It's present on the dashboard after signing in.
4. Opening Airtime loads a fresh page without it, under a policy with no script
   fingerprints.
5. It runs on `/chat-widget`.
6. Once switched off it's gone, and the chat button returns.
7. Deleting it is audit-logged.

The test passed 5 times in a row.

## Screenshots

`docs/screenshots/stage-09-scripts/`, each at 1440, 768 and 390 wide (made by
`scripts/shots-stage-09.mjs`):

- **Admin:** `admin-scripts`, `admin-script-editor`.
- **Visitor:** `public-chat`, `mobile-chat-page`.
- **Customer:** `dashboard-chat`, `pin-step-no-scripts`.

The chat widget in the screenshots is a small home-made demo, because real providers can't
load in the build sandbox.

## ⚠️ Please confirm

1. **Script-free pages:** the list above. Receipts and the wallet are included because they
   show tokens, PINs and bank details. Tell me if you want analytics on any of them.
2. **Admin panel:** scripts are off there by default. You can switch them on per script.
3. **One chatbot at a time.** Turn the current one off before switching another on.
4. **Strict policy over convenience.** Some tags inject code of their own, such as Tag
   Manager "Custom HTML" tags. That code is blocked and shows as "inline" under Blocked
   recently. Plain GA4, Meta Pixel and the usual chat widgets work with their domains
   allowed. Loosening this (`unsafe-inline`) would weaken protection for the whole site, so
   I haven't.
5. **Limits:** at most 30 scripts, each up to 64 KB.

## Notes

- Changes show on visitors' next page load.
- In production, confirm each widget works once its domains are allowed; the Blocked recently
  list shows what's missing.
