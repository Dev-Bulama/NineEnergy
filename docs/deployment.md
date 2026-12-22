# Deploying to Hostinger (hPanel)

The Nine Energy is a single Node.js app: the API serves the built website from
`apps/web/dist`, so one hPanel **Node.js Web App** runs everything. The database is an
hPanel "MySQL" database on the same plan. On Hostinger that is MariaDB. The app is tested on
MySQL 8, MariaDB 10.11 and MariaDB 11.4.

> hPanel menu names change from time to time. If a label below doesn't match, look for the
> nearest equivalent; the values to enter don't change.

Order of work: **staging first** (`staging.thenineenergy.com`), smoke test it, then repeat
on the main domain.

---

## 1. Before you start

| You need                                                  | Where                                |
| --------------------------------------------------------- | ------------------------------------ |
| A Business or Cloud hPanel plan with **Node.js Web Apps** | hPanel → Websites                    |
| Node.js **20.19 or newer** (22 LTS recommended)           | chosen when you create the app       |
| A database and user (MySQL 8 or MariaDB 10.11+)           | hPanel → Databases → MySQL Databases |
| A mailbox for sending, e.g. `no-reply@thenineenergy.com`  | hPanel → Emails                      |
| A subdomain `staging` pointing at the plan                | hPanel → Domains → Subdomains        |
| Access to this GitHub repository (deploy from Git)        | GitHub                               |

Keep these **outside** the app folder, because a redeploy from Git can replace the folder:

```
/home/<user>/nine-data/.env      the configuration (section 4)
/home/<user>/nine-data/uploads   KYC documents, avatars, ticket files (private)
/home/<user>/nine-data/media     service logos cached from VTpass
/home/<user>/nine-backups        nightly backups (section 8)
```

---

## 2. Create the database

1. hPanel → **Databases → MySQL Databases** → create database `u123_nine` and user
   `u123_nine` with a long generated password. hPanel adds your account prefix (`u123_`).
2. Note the host (usually `localhost`), database name, user and password.
3. phpMyAdmin is not needed. The app creates and upgrades every table itself (step 5).

For staging, create a **separate** database (`u123_nine_staging`). Never point staging at
the live database.

---

## 3. Create the Node.js app

hPanel → **Websites → Add website → Node.js Apps** (or **Node.js** on an existing site):

| Setting                       | Value                                                                                                                           |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Setting                       | Value                                                                                                                           |
| ----------------------------  | -----                                                                                                                           |
| Source                        | GitHub: this repository. Staging: branch `claude/wizardly-thompson-2imlxq` (the latest release), until it is merged into `main` |
| Node.js version               | **22.x** (not 18: the app needs 20.19 or newer, and `npm run preflight` checks it)                                              |
| Root / application directory  | repository root                                                                                                                 |
| Install command               | `npm ci` (works with or without `NODE_ENV=production`)                                                                          |
| Build command                 | `npm run build`                                                                                                                 |
| Start command                 | `npm start`                                                                                                                     |
| Entry file (if asked instead) | `server.js`                                                                                                                     |
| Output directory (if asked)   | leave empty (the app serves its own build)                                                                                      |
| Domain                        | `staging.thenineenergy.com`                                                                                                     |

The build only compiles the website (`apps/web/dist`); the API runs from source and needs no
build step. Everything the build and the app need is a regular dependency, so a
production-only install works too.

---

## 4. Environment variables

**Recommended: one file outside the app folder.** Generate it with fresh secrets and a strong
first-admin password:

```bash
node scripts/gen-env.mjs https://staging.thenineenergy.com > staging.env
```

Fill every `FILL_ME` (database, mailbox, your home folder, admin email and phone), then upload
it with File Manager as **`/home/<user>/nine-data/.env`**. The app, and the SSH commands in
section 5, read it from there automatically. Redeploys don't touch it.

Why not only the hPanel **Environment variables** panel: values typed there reach the running
app but usually not an SSH terminal, so `npm run migrate` would not find the database. If you
also use the panel, its values win over the file.

Every key is documented in [`.env.example`](../.env.example); this is the production subset:

| Key                                                                       | Production value                                                        |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `NODE_ENV`                                                                | `production`                                                            |
| `PORT`                                                                    | what hPanel assigns (often set for you)                                 |
| `APP_URL`                                                                 | `https://staging.thenineenergy.com` (live: `https://thenineenergy.com`) |
| `CORS_ORIGINS`                                                            | same as `APP_URL` (comma-separate extra https origins if ever needed)   |
| `TRUST_PROXY`                                                             | `1` (hPanel puts one proxy in front of the app)                         |
| `DB_HOST` / `DB_PORT`                                                     | `localhost` / `3306`                                                    |
| `DB_NAME` / `DB_USER` / `DB_PASSWORD`                                     | from step 2                                                             |
| `DB_ALLOW_PUBLIC_KEY_RETRIEVAL`                                           | `false`                                                                 |
| `APP_ENCRYPTION_KEY`                                                      | generated, **and stored in your password manager** (see below)          |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `COOKIE_SECRET`, `CRON_SECRET` | generated, each different                                               |
| `UPLOADS_DIR`                                                             | `/home/<user>/nine-data/uploads`                                        |
| `MEDIA_DIR`                                                               | `/home/<user>/nine-data/media`                                          |
| `SMTP_HOST` / `SMTP_PORT`                                                 | `smtp.hostinger.com` / `465`                                            |
| `SMTP_USER` / `SMTP_PASSWORD` / `SMTP_FROM`                               | the sending mailbox                                                     |
| `SCHEDULER`                                                               | `on` (see section 7)                                                    |
| `LOG_LEVEL`                                                               | `info`                                                                  |
| `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD` / `SUPERADMIN_PHONE`           | first admin, for step 5 only                                            |

VTpass, Paystack, Termii and captcha keys are **not** environment variables in production.
An admin enters them in **Admin → Settings → Integrations**, where they are stored encrypted
with `APP_ENCRYPTION_KEY`.

**`APP_ENCRYPTION_KEY` cannot be changed or lost.** It decrypts provider keys, electricity
tokens and 2FA secrets. Losing it makes those unreadable, even from a backup. Keep a copy
in a password manager, separate from the database backups.

The app refuses to start in production if the configuration is unsafe: a `FILL_ME` left in,
placeholder or repeated secrets, an http `APP_URL`, localhost origins or an empty database
password. It lists every problem in the app log.

---

## 5. First deploy

**The app sets up its own database.** On every start it runs pending migrations and the
production seed (settings, site text, roles, system ledger accounts, first Super Admin; never
demo data). Both are safe to repeat and never delete or overwrite data. The log shows
`database updated: N migration(s) applied` or `database up to date`. Set `AUTO_MIGRATE=off` to
do it by hand instead with the two commands below.

From the app's **terminal / SSH** (hPanel → Advanced → SSH Access), in the app folder:

```bash
npm run migrate        # creates or upgrades every table
```

```bash
npm run seed:prod      # settings, site text, roles, system ledger accounts, first Super Admin. No demo data.
```

```bash
npm run preflight      # checks config, database, admin, build, folders and email login
```

Fix anything marked FAIL, then **start (or restart) the app** in hPanel. Sign in at
`/admin/login` with `SUPERADMIN_EMAIL` and `SUPERADMIN_PASSWORD`. Staff must set up two-step
verification on first sign-in, so have an authenticator app ready. Then remove the
`SUPERADMIN_PASSWORD` line from the file. The account stays; the line is only read by
`seed:prod`.

**Until an SMS provider (Termii) is connected,** turn off **Admin → Settings → Security →
"Customers must verify their phone"**. Otherwise new customers wait for a text that never
comes. Email verification still applies.

`seed:prod` is safe to run again: it only adds what is missing and never creates demo users,
wallets or transactions in production. Services and prices are not seeded. They arrive when
an admin connects VTpass and imports the catalogue (section 9). Until then the site shows
services as unavailable.

---

## 6. HTTPS

1. hPanel → **Security → SSL**: install the free SSL certificate for the domain (and the
   staging subdomain).
2. Turn on **Force HTTPS** (http → https redirect).
3. The app sends `Strict-Transport-Security` and marks cookies `Secure` in production. Only
   do this once HTTPS works, or browsers will refuse the site for a year.

---

## 7. Background jobs

The app runs its own jobs (requery pending orders, VTpass balance, catalogue sync, scheduled
purchases, bulk batches, webhooks to resellers, nightly ledger check) when `SCHEDULER=on`.
Several app instances are safe: each job takes a database lock, so it runs once.

hPanel can put a Node app to sleep or restart it. As a safety net, add **hPanel → Advanced →
Cron Jobs** that call the same jobs over HTTPS (replace the secret with your `CRON_SECRET`):

| Every       | Command                                                                                                             |
| ----------- | ------------------------------------------------------------------------------------------------------------------- |
| 5 minutes   | `curl -fsS -X POST -H "X-Cron-Secret: SECRET" https://staging.thenineenergy.com/internal/cron/requery-transactions` |
| 5 minutes   | `curl -fsS -X POST -H "X-Cron-Secret: SECRET" https://staging.thenineenergy.com/internal/cron/scheduled-purchases`  |
| 5 minutes   | `curl -fsS -X POST -H "X-Cron-Secret: SECRET" https://staging.thenineenergy.com/internal/cron/bulk-purchases`       |
| 15 minutes  | `curl -fsS -X POST -H "X-Cron-Secret: SECRET" https://staging.thenineenergy.com/internal/cron/reconcile-fundings`   |
| 15 minutes  | `curl -fsS -X POST -H "X-Cron-Secret: SECRET" https://staging.thenineenergy.com/internal/cron/vtpass-balance`       |
| hourly      | `curl -fsS -X POST -H "X-Cron-Secret: SECRET" https://staging.thenineenergy.com/internal/cron/webhooks-out`         |
| daily 02:00 | `curl -fsS -X POST -H "X-Cron-Secret: SECRET" https://staging.thenineenergy.com/internal/cron/ledger-integrity`     |
| daily 03:00 | `curl -fsS -X POST -H "X-Cron-Secret: SECRET" https://staging.thenineenergy.com/internal/cron/catalogue-sync`       |
| daily 03:30 | backup, see [backups.md](backups.md)                                                                                |

If you run the jobs only from cron, set `SCHEDULER=off`. Admin → System shows when each job
last ran.

---

## 8. Backups

See [backups.md](backups.md): hPanel's own backups plus a nightly dump you control, and how
to restore.

---

## 9. Smoke test

From any computer with Node.js and this repository:

```bash
npm run smoke -- https://staging.thenineenergy.com
```

It is read-only (no sign-in, no purchases), so it is safe against the live site too. It
checks: health and database, security headers (CSP, HSTS, nosniff), the http → https
redirect, robots and sitemap use the right domain, the installable-app files, long caching
and no public source maps, that private API routes need sign-in, that development tools
and `.env` / `.git` aren't exposed, and the cookie flags. Every line must say PASS.

Then by hand, on staging:

1. Sign in as the Super Admin and turn on 2FA (**Settings → Security**).
2. **Admin → Settings → Integrations → VTpass**: enter the **sandbox** keys, test the
   connection, enable it.
3. **Admin → VTpass → Catalogue**: import services, set prices, publish.
4. Create a customer account, fund the wallet (Paystack test mode), buy airtime with the
   sandbox test number, check the receipt.
5. `GET /api/v1/health` should now show `vtpass: up`.

Only after this passes on staging do the same on the live domain, with **live** VTpass and
Paystack keys entered in the live admin.

---

## 10. Updating

1. Push to the branch hPanel deploys (or redeploy in hPanel). hPanel runs install and build.
2. Nothing to run: the app applies new migrations itself when it restarts (unless
   `AUTO_MIGRATE=off`). Migrations only add or change; they are tested both up and down on
   every build.
3. Restart the app. Open tabs pick up the new version on their next page load.
4. `npm run smoke -- https://…` again.

Rolling back code: redeploy the previous tag. Roll back the database with
`npm run migrate:rollback` only if the release notes say a migration must be undone. That
step can delete data, so take a backup first.

---

## 11. Monitoring

- `GET /api/v1/health` returns 200 while the app and database are up (503 if the database
  is down). It also reports `vtpass` (`up`, `down`, `not_connected`) and `jobs`
  (`up` or `stale`, plus orders awaiting requery). Point an uptime monitor at it.
- Admin → System → Health shows the same, plus job history and the VTpass balance.
- App logs: hPanel → the Node.js app → Logs. They are JSON with a request ID on every line;
  passwords, PINs, tokens, keys and card data are redacted.

---

## 12. Troubleshooting

### 403 or 503 around a deploy

| When you see it                                                                                                             | Cause                                                                                  | What to do                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **503 for up to a minute while deploying or restarting**                                                                    | the host stops the old app before the new one is listening. This is normal             | wait. Visitors who have been to the site before see an "Updating…" page that reloads by itself, and open pages retry their data. Deploy at quiet times.                                                                                                                                                                                                                                                                                              |
| **503 on the first visit after a quiet period**                                                                             | hPanel stops idle apps and starts them on the next visit (about 1 s for this app)      | normal; the request retries. An uptime monitor on `/api/v1/health` every 5 minutes keeps the app awake.                                                                                                                                                                                                                                                                                                                                              |
| **503 that never clears**                                                                                                   | the app crashes on start                                                               | hPanel → the app → **Logs**. Check the Node version is **22**, and run `npm run preflight`. A configuration mistake shows the "being set up" page instead of crashing.                                                                                                                                                                                                                                                                               |
| **503 that never clears, log says ``version `GLIBC_2.xx' not found``**                                                      | a native module built for a newer Linux than the server's                              | fixed in v0.12.3: password hashing uses a library built for glibc 2.14+ with a WebAssembly fallback, and the image library loads only when used. Redeploy with a clean install. `npm run preflight` shows "password hashing works (native argon2)".                                                                                                                                                                                                  |
| **`SETUP_INCOMPLETE`, or log says `[ER_NO_SUCH_TABLE]` / `run npm run migrate`, health says `NOT_MIGRATED`**                | the database in `DB_NAME` has no tables yet                                            | restart the app (v0.12.6+ sets up the database on start; the log shows why if it can't), or run `npm run migrate` then `npm run seed:prod` in SSH. Check `DB_NAME` is the database you migrated.                                                                                                                                                                                                                                                     |
| **`INTERNAL_ERROR` or `DATABASE_UNAVAILABLE`, log shows `read ECONNRESET`, `scheduler tick failed`, `scripts unavailable`** | the database closed pooled connections that had been idle (or was briefly unreachable) | fixed in v0.12.4: every connection is checked before use and replaced if dead, idle ones are closed after `DB_IDLE_TIMEOUT_MS`, and keep-alive is on. A real outage now answers `DATABASE_UNAVAILABLE` (503) instead of a generic error. Find the request by its `requestId`: the log line with the same `reqId` names the route and the error code. If it continues, check `DB_HOST`/`DB_PORT`/`DB_USER`/`DB_PASSWORD` and run `npm run preflight`. |
| **503 under load, log shows "Too many connections"**                                                                        | the database's per-user connection limit                                               | keep `DB_POOL_MAX=5` (the default); lower it if hPanel runs several app processes.                                                                                                                                                                                                                                                                                                                                                                   |
| **403 on the whole site**                                                                                                   | the domain is not attached to the Node.js app yet, so the host serves an empty folder  | in hPanel, make sure the domain points to the Node.js app (not a plain website) and the app is **running**.                                                                                                                                                                                                                                                                                                                                          |
| **403 only when saving something in the admin**                                                                             | the host's firewall (ModSecurity/Imunify) blocked the request                          | the app already encodes scripts to avoid this. If it still happens, ask Hostinger support to whitelist that rule for your domain and send them the time and URL.                                                                                                                                                                                                                                                                                     |
| **403 "Your session check failed"**                                                                                         | an old tab or cleared cookies                                                          | the app renews the token and retries by itself. If it persists, sign out and in.                                                                                                                                                                                                                                                                                                                                                                     |
| **403 "You don't have access"**                                                                                             | the signed-in account lacks that admin permission, or 2FA isn't set up                 | expected; Admin → Roles.                                                                                                                                                                                                                                                                                                                                                                                                                             |

| Symptom                                                   | Check                                                                                  |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Every page says "We'll be right back… being set up"       | a configuration problem: the log lists it; fix it in `~/nine-data/.env`, restart       |
| 503 on every page                                         | database credentials; `npm run preflight`                                              |
| Login works but you're signed out on refresh              | `APP_URL` must be the exact https address; `TRUST_PROXY=1`                             |
| Everyone shares one rate limit (many "Too many attempts") | `TRUST_PROXY` too low: the app sees the proxy's IP                                     |
| Emails don't arrive                                       | `npm run preflight` checks the SMTP login; use the full mailbox address as `SMTP_USER` |
| Uploaded files vanish after a deploy                      | `UPLOADS_DIR` / `MEDIA_DIR` must be outside the app folder                             |
| Services show "temporarily unavailable"                   | VTpass not enabled in Admin → Integrations, or `health` shows `vtpass: down`           |
