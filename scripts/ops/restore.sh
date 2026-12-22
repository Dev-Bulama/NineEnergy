#!/usr/bin/env bash
# Restore a backup made by backup.sh into a database. Refuses to overwrite a database that
# already has tables unless FORCE=1, because restoring over live data deletes what happened
# since the backup. Restore into a NEW database first, check it, then switch DB_NAME.
#
#   DB_NAME=u123_nine_restore bash scripts/ops/restore.sh ~/nine-backups/db-u123_nine-....sql.gz
set -euo pipefail
file="${1:?usage: restore.sh <db-backup.sql.gz>}"
: "${DB_NAME:?set DB_NAME (the database to restore into)}"
MYSQL="${MYSQL:-$(command -v mariadb || command -v mysql || echo mysql)}"

tables=$("$MYSQL" -N -e "select count(*) from information_schema.tables where table_schema='$DB_NAME'")
if [ "$tables" != "0" ] && [ "${FORCE:-}" != "1" ]; then
  echo "$DB_NAME already has $tables tables. Restore into an empty database, or set FORCE=1." >&2
  exit 1
fi
gzip -dc "$file" | "$MYSQL" --default-character-set=utf8mb4 "$DB_NAME"
echo "restored $(basename "$file") into $DB_NAME"
