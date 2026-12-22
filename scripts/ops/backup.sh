#!/usr/bin/env bash
# Nightly backup for hPanel (Cron Jobs → run daily). Dumps the database and archives uploads,
# keeps the last $KEEP_DAYS days. Credentials come from ~/.my.cnf (chmod 600), never the
# command line, so they don't show in the process list or cron emails.
#
#   BACKUP_DIR=$HOME/nine-backups DB_NAME=u123_nine UPLOADS_DIR=$HOME/nine-data/uploads \
#     bash scripts/ops/backup.sh
#
# ~/.my.cnf:
#   [client]
#   user=u123_nine
#   password=...
#   host=localhost
set -euo pipefail
umask 077

: "${DB_NAME:?set DB_NAME}"
BACKUP_DIR="${BACKUP_DIR:-$HOME/nine-backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"
# MariaDB 11+ (hPanel's database server) ships mariadb-dump only; MySQL ships mysqldump.
MYSQLDUMP="${MYSQLDUMP:-$(command -v mariadb-dump || command -v mysqldump || echo mysqldump)}"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_DIR"

db_file="$BACKUP_DIR/db-$DB_NAME-$stamp.sql.gz"
# --single-transaction: a consistent snapshot without locking InnoDB tables (purchases keep
# working during the dump). --routines/--triggers for completeness; no events are used.
"$MYSQLDUMP" --single-transaction --quick --routines --triggers --no-tablespaces \
  --default-character-set=utf8mb4 "$DB_NAME" | gzip -9 > "$db_file.part"
# A dump that ends without its completion marker is truncated: fail loudly, keep the old ones.
if ! gzip -dc "$db_file.part" | tail -n 1 | grep -q "Dump completed"; then
  rm -f "$db_file.part"
  echo "backup FAILED: dump incomplete" >&2
  exit 1
fi
mv "$db_file.part" "$db_file"

if [ -n "${UPLOADS_DIR:-}" ] && [ -d "$UPLOADS_DIR" ]; then
  tar -czf "$BACKUP_DIR/uploads-$stamp.tar.gz" -C "$(dirname "$UPLOADS_DIR")" "$(basename "$UPLOADS_DIR")"
fi

find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'db-*.sql.gz' -o -name 'uploads-*.tar.gz' \) \
  -mtime +"$KEEP_DAYS" -delete

echo "backup ok: $(basename "$db_file") ($(du -h "$db_file" | cut -f1))"
