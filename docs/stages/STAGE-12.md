# Stage 12: Hardening and deployment (web)

**Tag:** `v0.12.0` · **Branch:** `stage/12-hardening`

Security review, load test on the purchase endpoint, accessibility pass, backups, hPanel
deployment guide with scripts, and a full production-mode rehearsal.

**The staging deployment itself is not done.** I have no access to hPanel (no credentials,
and the host isn't reachable from this environment). Everything needed is ready. Section
"What you need to do" lists the steps.

## What's in it

### Security review (12a)

Full write-up: [`docs/security-review.md`](../security-review.md). It maps every §11 item to
its implementation and tests. Findings fixed:

| Finding                                                                                      | Fix                                                                                                                            |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Reseller `X-API-Key` and webhook secrets weren't in the log redaction list                   | redacted, with a test                                                                                                          |
| Request logs kept full URLs, so reset-link tokens would be logged                            | secret query values redacted. Request lines are now compact (no response headers).                                             |
| `trust proxy` was hard-coded                                                                 | `TRUST_PROXY` setting (default 1 for hPanel)                                                                                   |
| Production started with dev or repeated secrets                                              | startup guard: refuses placeholder, repeated or short secrets, http `APP_URL`, localhost or http origins, an empty DB password |
| Missing build files (old chunks after a redeploy, `.map` probes) got the app page with a 200 | 404. Open tabs reload once to pick up a new release.                                                                           |
| Health only checked the database                                                             | adds VTpass (`up`, `down`, `not_connected`, read from the background checks) and the job queue                                 |
| Captcha enforcement had no test                                                              | `captcha.test` (signup, sign-in after failures, site key only)                                                                 |

`access.test` (new) walks all 269 routes. Signed-out visitors get 401 everywhere outside an
explicit public list, customers get 403 on every admin route, the cron endpoint needs its
secret, and reseller routes reject a bad key. `npm audit`: 0 vulnerabilities.

### Load test (12b)

[`docs/load-test.md`](../load-test.md). Results on 4 cores:

- **Sustained:** 400 purchases at 50 per second, p95 1.1 s.
- **Retry storm:** 200 retries produced exactly one order per idempotency key.
- **Overdraw:** 15 simultaneous buys on a wallet that covers 5 bought exactly 5.

After the run the ledger was balanced, no wallet was negative and there were no server
errors. `scripts/load-purchase.mjs` exits non-zero if any money check fails.

### Accessibility (12c)

`tests/e2e/a11y.spec.js` (new) checks every page at 1440, 768 and 390 px:

- **Pages covered:** every signed-in customer page (24, with real data: an order, a ticket,
  a bulk batch), the admin pages not covered by earlier suites (12) and the public pages.
- **Per page:** axe WCAG 2.1 A/AA with no serious or critical issues, no sideways scroll,
  and a keyboard pass where the first 30 Tab stops must each show a visible focus indicator.

Fixed:

- "Service unavailable" and the Rewards empty state had no page heading (`EmptyState` now
  takes `as="h1"`).
- The CMS page preview scrolled but couldn't be reached by keyboard. It is now a labelled,
  focusable region.
- The installable app's "Buy electricity" shortcut pointed at a wrong address.

### Deployment (12d)

| File                                           | What                                                                                                                                                                                                                        |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`docs/deployment.md`](../deployment.md)       | hPanel step by step: database, Node.js app, every environment variable, first deploy, HTTPS, cron jobs, smoke test, updating, monitoring, troubleshooting                                                                   |
| [`docs/backups.md`](../backups.md)             | hPanel backups plus a nightly dump you control, off-site copy, restore, monthly restore test                                                                                                                                |
| `npm run preflight` (`scripts/preflight.mjs`)  | on the server: config, database, migrations, Super Admin, no demo accounts, build, writable folders outside the app, SMTP login                                                                                             |
| `npm run smoke -- <url>` (`scripts/smoke.mjs`) | read-only check of a deployed site: health, CSP/HSTS/nosniff, http→https, robots and sitemap domain, PWA files, caching and no source maps, private API needs sign-in, no dev tools, `.env` or `.git` exposed, cookie flags |
| `scripts/ops/backup.sh`, `restore.sh`          | consistent dump plus uploads archive, 14-day retention, truncation check. Restore refuses a non-empty database.                                                                                                             |
| `MEDIA_DIR` in `.env.example`                  | logo cache folder, documented next to `UPLOADS_DIR` (both outside the app folder on hPanel)                                                                                                                                 |

## Production rehearsal

Run here, as close to hPanel as I can get:

1. New database, `npm run migrate`, `npm run seed:prod`: 15 migrations, 1 Super Admin, no
   demo data. Running the seed again added nothing.
2. `npm run preflight`: Ready, with two expected warnings (email driver `log`, scheduler off).
3. Started with `NODE_ENV=production`, fresh random secrets, an https `APP_URL`.
4. `npm run smoke`: **10/10 passed** (the http→https check only runs against https, so the
   real staging run covers it).
5. Browser: public pages, admin sign-in, the required 2FA enrolment, then dashboard,
   integrations, catalogue, system, users and content. No console errors, CSP violations or
   5xx.
6. Cron endpoints: 401 without the secret, run with it.
7. Log check: no passwords, tokens, cookies or secrets. A reset-link token shows as
   `REDACTED`.
8. Backup, then restore into an empty database: same migrations, users and settings. A
   second restore was refused.

## Tests

| Suite                                                        | Result                                                                    |
| ------------------------------------------------------------ | ------------------------------------------------------------------------- |
| Unit                                                         | 26 shared · 79 api · 38 web, all pass                                     |
| Integration (MySQL, migrations rolled back and re-run first) | 180 pass (new: `access`, `captcha`, health checks, 404 for missing files) |
| E2E (Playwright, 3 viewports)                                | 217 pass, 11 skipped (mobile- or desktop-only by design)                  |
| Production build check                                       | OK                                                                        |

## Screenshots

`docs/screenshots/stage-12-hardening/`, 22 images:

- **Production rehearsal:** home, services, staff 2FA enrolment, admin dashboard on an empty
  live-style database, integrations with nothing connected yet. All at 1440, 768 and 390 px.
- **Accessibility fixes:** keyboard focus ring and "Service unavailable" with its heading at
  all three widths, plus the CMS preview region at 1440 px.

## What you need to do

1. Create the staging subdomain, database and Node.js app as in `docs/deployment.md` §1–4.
2. In the app terminal, run `npm run migrate`, `npm run seed:prod`, then `npm run preflight`.
3. Turn on SSL and Force HTTPS, then start the app.
4. From any computer: `npm run smoke -- https://staging.thenineenergy.com`. Or send me the
   URL and I'll run it.
5. Do the manual checks in §9: 2FA, VTpass sandbox keys, import the catalogue, fund with
   Paystack test mode, buy airtime.

## Defaults I chose (please confirm)

- **`TRUST_PROXY=1`:** hPanel has one proxy in front of the app. If rate limits seem
  shared by everyone, this needs to be 2.
- **Health status:** "degraded" (still HTTP 200) when no job has run for 10 minutes or
  VTpass checks fail. Only a database outage returns 503, so an uptime monitor pages you
  only for real downtime.
- **Backups:** nightly at 03:30, 14 days on the server, weekly off-site copy by hand.
- **Jobs:** in-process scheduler on, with hPanel cron as a safety net. Each job takes a
  database lock, so the two never double-run.
- **Old tabs after a release** reload once automatically instead of showing an error.

---

## v0.12.1: deploy-readiness check

A full rehearsal of a first hPanel deployment, run before the real one:

- **Code:** a fresh copy of the repository, installed with `NODE_ENV=production npm ci`, then
  built.
- **Database:** a MariaDB 11.4 database whose user has rights on that database only, as on
  hPanel.
- **Front:** an HTTPS proxy, with the browser addressing `https://staging.thenineenergy.com`.
- **Outside services:** a real SMTP mailbox (with login), plus mock VTpass and Paystack.
- **Configuration:** read only from `~/nine-data/.env`, as generated by
  `scripts/gen-env.mjs`.

### Found and fixed

| Problem                                                           | Would have caused                                                 | Fix                                                                                                              |
| ----------------------------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `seed:prod` needed `cross-env`, a dev-only package                | seed step fails on a production-only install                      | `apps/api/scripts/seed-prod.js`, runtime packages only                                                           |
| Vite, Tailwind and PostCSS were dev-only                          | build fails if hPanel installs with `NODE_ENV=production`         | moved to regular dependencies                                                                                    |
| hPanel panel variables don't reach SSH sessions                   | `npm run migrate` / `seed:prod` can't find the database           | the app and all commands also read `~/nine-data/.env` (outside the app folder, survives redeploys)               |
| MariaDB 11 has no `mysqldump` or `mysql` commands                 | nightly backup and restore fail                                   | scripts use `mariadb-dump` / `mariadb` when present                                                              |
| Log redaction hid every `code` field                              | SMTP (`EAUTH`) and database error codes invisible when diagnosing | only codes in request bodies are hidden; error codes stay readable                                               |
| A 20-digit token sent as an unquoted JSON number would be rounded | customer gets a wrong electricity token                           | provider JSON keeps big numbers as exact digits; text token fields win. The mock now makes real 20-digit tokens. |
| A placeholder left in the env file                                | confusing failures later                                          | the app refuses to start and names every `FILL_ME`                                                               |
| Some hPanel setups ask for an entry file                          | "start file not found"                                            | root `server.js`                                                                                                 |

### Rehearsal result (all on MariaDB 11.4)

- **Install and build:** `npm ci` and `npm run build` with `NODE_ENV=production`.
- **First-deploy commands:** `migrate` (15 migrations), `seed:prod` (twice; the second run
  added nothing), `preflight`: Ready, including a real SMTP login.
- **Smoke test** through HTTPS: everything passes except the http→https redirect, which is
  hPanel's "Force HTTPS" switch.
- **Browser journey, 17/17 steps:**
  - **Admin:** first sign-in with the generated password, 2FA enrolment, connect VTpass,
    test the connection, Paystack keys saved masked, import the catalogue, turn off phone
    verification.
  - **Customer:** sign up, verification code by email, set a PIN, fund ₦5,000 through
    Paystack checkout (webhook), buy airtime, buy electricity (token plus PDF receipt), a
    failed purchase refunded (balance exactly ₦2,500), receipt email, password reset from
    the emailed link.
  - **Back office:** admin finds the customer and transactions, ledger integrity OK, a cron
    call runs a job, health shows VTpass up.
  - No page errors, CSP violations or server errors.
- **Logs:** no passwords, secrets, provider keys, PINs, 2FA keys, one-time codes or tokens;
  reset links show `token=REDACTED`.
- **Uploads:** avatar stored under `UPLOADS_DIR`; nothing written into the app folder.
- **Redeploy** (app folder deleted, reinstalled, rebuilt, restarted): balance, avatar and
  transactions intact.
- **Backup and restore** with MariaDB tools only: identical counts and balances. A second
  app on the restored copy signs in and decrypts electricity tokens; restoring over data is
  refused.

### Test suites

| Suite                  | MySQL 8 | MariaDB 10.11 | MariaDB 11.4 |
| ---------------------- | ------- | ------------- | ------------ |
| Integration            | 180     | 180           | 180          |
| E2E (3 viewports)      | 217     | not run       | 217          |
| Load test money checks | pass    | not run       | pass         |
