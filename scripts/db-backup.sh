#!/usr/bin/env bash
# Postgres backup: one pg_dump custom-format file per run, timestamped (UTC).
#
#   scripts/db-backup.sh [DATABASE_URL] [OUT_DIR]
#
# DATABASE_URL defaults to $DATABASE_URL; OUT_DIR to $BACKUP_DIR or ./backups.
# Writes <OUT_DIR>/<db>-<YYYYMMDDTHHMMSSZ>.dump (+ .sha256), atomically (a
# partial file never carries the final name), checks the archive is readable,
# and prints the path. BACKUP_KEEP_DAYS=N also deletes this database's dumps
# older than N days from OUT_DIR. Needs pg_dump/pg_restore of the server's
# major version or newer.
set -euo pipefail

db_url="${1:-${DATABASE_URL:-}}"
out_dir="${2:-${BACKUP_DIR:-backups}}"
if [[ -z "$db_url" ]]; then
  echo "usage: $0 [DATABASE_URL] [OUT_DIR]  (or set DATABASE_URL)" >&2
  exit 2
fi

db_name="${db_url##*/}"
db_name="${db_name%%\?*}"
if [[ ! "$db_name" =~ ^[A-Za-z0-9_-]+$ ]]; then
  echo "cannot read a database name from the URL" >&2
  exit 2
fi

mkdir -p "$out_dir"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="$out_dir/$db_name-$stamp.dump"
partial="$file.partial"
trap 'rm -f "$partial"' EXIT

# Custom format: compressed, restorable selectively and in parallel. No
# owners/grants, so it restores into any role's database.
pg_dump --format=custom --compress=6 --no-owner --no-privileges \
  --file="$partial" "$db_url"
pg_restore --list "$partial" >/dev/null # the archive's table of contents reads back
mv "$partial" "$file"

if command -v sha256sum >/dev/null; then
  (cd "$out_dir" && sha256sum "$(basename "$file")" >"$(basename "$file").sha256")
else
  (cd "$out_dir" && shasum -a 256 "$(basename "$file")" >"$(basename "$file").sha256")
fi

if [[ -n "${BACKUP_KEEP_DAYS:-}" ]]; then
  find "$out_dir" -maxdepth 1 -type f \
    \( -name "$db_name-*.dump" -o -name "$db_name-*.dump.sha256" \) \
    -mtime "+$BACKUP_KEEP_DAYS" -print -delete >&2
fi

echo "$file"
