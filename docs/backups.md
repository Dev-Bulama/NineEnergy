# Backups and restore

Two layers, because each covers what the other doesn't:

1. **hPanel's automatic backups**: the whole account, kept by Hostinger. Daily or weekly
   depending on the plan (hPanel → Files → Backups). Good for "restore everything".
2. **A nightly dump you control**: `scripts/ops/backup.sh`. Database plus uploads, kept for
   14 days in `~/nine-backups`, copied off the server weekly. Good for restoring one
   database without touching the rest, and for a copy that doesn't depend on the host.

What is **not** in any backup and must be kept separately, in a password manager:

- `APP_ENCRYPTION_KEY`: without it, provider keys, electricity tokens and 2FA secrets in a
  backup cannot be decrypted.
- The other secrets and the database password (they can be regenerated, but everyone gets
  signed out and the cron jobs need the new `CRON_SECRET`).

---

## Nightly dump

1. Create `~/.my.cnf` (SSH) so the password never appears in a command:

   ```ini
   [client]
   user=u123_nine
   password=THE_DB_PASSWORD
   host=localhost
   ```

   ```bash
   chmod 600 ~/.my.cnf
   ```

2. hPanel → **Advanced → Cron Jobs** → daily at 03:30:

   ```bash
   DB_NAME=u123_nine UPLOADS_DIR=$HOME/nine-data/uploads BACKUP_DIR=$HOME/nine-backups bash $HOME/<app-folder>/scripts/ops/backup.sh
   ```

The script uses `mariadb-dump` (Hostinger's MariaDB) or `mysqldump`, whichever the server has.
It takes a consistent snapshot without locking tables (`--single-transaction`), so
purchases keep working while it runs. It checks that the dump finished: a cut-off dump is
deleted and the cron run fails, which hPanel emails you. It keeps `KEEP_DAYS` days
(default 14). Files are readable only by your account.

**Off-site copy:** once a week, download the newest `db-*.sql.gz` and `uploads-*.tar.gz`
from hPanel → File Manager (or `scp`) to storage you control. A backup on the same server
is gone if the server or account is.

Media (`MEDIA_DIR`) is not backed up: it only holds logos the catalogue sync downloads
again.

---

## Restore

Always restore into a **new, empty database** first, check it, then switch over. Restoring
over the live database deletes every order, funding and ledger entry made since the backup.

1. hPanel → Databases: create `u123_nine_restore` (same user, or grant it).
2. SSH:

   ```bash
   DB_NAME=u123_nine_restore bash scripts/ops/restore.sh ~/nine-backups/db-u123_nine-20270101T033000Z.sql.gz
   ```

   It refuses to write into a database that already has tables (override with `FORCE=1`
   only if you mean it).

3. Point a staging copy at it (`DB_NAME=u123_nine_restore`) and check: sign in, open recent
   transactions, Admin → Wallet → Integrity check shows no differences.
4. To make it live: put the site in maintenance mode (Admin → Settings), change `DB_NAME`
   on the live app, restart, `npm run migrate` (in case the backup predates a release),
   turn maintenance off.
5. Uploads: `tar -xzf ~/nine-backups/uploads-<stamp>.tar.gz -C ~/nine-data/`.

After a restore, payments and purchases made between the backup and the restore exist only
at Paystack and VTpass. Admin → VTpass → Import and Reconciliation pull VTpass's records
back in. Paystack fundings are replayed by the funding reconciliation job (or from the
Paystack dashboard). Do not refund or re-credit anyone by hand until those have run.

---

## Test the restore

A backup that has never been restored is a guess. Once a month, and after any change to the
scripts, restore the newest dump into a scratch database (steps 1–3 above), then drop it.
This was rehearsed for Stage 12: dump, restore into an empty database (same migrations,
users and settings as the source), and a second restore correctly refused.
