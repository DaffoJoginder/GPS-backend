#!/usr/bin/env bash
# Restores a db-backup.sh dump into a NEW database (never over an existing one).
#
#   scripts/db-restore.sh <dump-file> <target-db-name> [ADMIN_URL]
#
# ADMIN_URL is any connection URL on the target server whose role may
# CREATE DATABASE; it defaults to $DATABASE_URL with its database replaced
# by `postgres`. The target must not exist: restore next to production,
# check it, then switch DATABASE_URL (or rename databases) deliberately.
# The .sha256 next to the dump is verified when present.
set -euo pipefail

dump="${1:-}"
target="${2:-}"
admin_url="${3:-}"
if [[ -z "$dump" || -z "$target" ]]; then
  echo "usage: $0 <dump-file> <target-db-name> [ADMIN_URL]" >&2
  exit 2
fi
if [[ ! -f "$dump" ]]; then
  echo "no such dump: $dump" >&2
  exit 2
fi
if [[ ! "$target" =~ ^[A-Za-z0-9_-]+$ ]]; then
  echo "target database name may only hold letters, digits, _ and -" >&2
  exit 2
fi
if [[ -z "$admin_url" ]]; then
  if [[ -z "${DATABASE_URL:-}" ]]; then
    echo "pass ADMIN_URL or set DATABASE_URL" >&2
    exit 2
  fi
  base="${DATABASE_URL%%\?*}"
  admin_url="${base%/*}/postgres"
fi
target_url="${admin_url%%\?*}"
target_url="${target_url%/*}/$target"

if [[ -f "$dump.sha256" ]]; then
  (
    cd "$(dirname "$dump")"
    if command -v sha256sum >/dev/null; then
      sha256sum --check --status "$(basename "$dump").sha256"
    else
      shasum -a 256 --check --status "$(basename "$dump").sha256"
    fi
  ) || {
    echo "checksum mismatch: $dump" >&2
    exit 1
  }
fi

exists="$(psql "$admin_url" -XtAc "SELECT 1 FROM pg_database WHERE datname = '$target'")"
if [[ "$exists" == "1" ]]; then
  echo "database $target already exists; restore into a new name" >&2
  exit 1
fi

psql "$admin_url" -X -v ON_ERROR_STOP=1 -qc "CREATE DATABASE \"$target\""
pg_restore --no-owner --no-privileges --exit-on-error --jobs=4 \
  --dbname="$target_url" "$dump"
psql "$target_url" -X -v ON_ERROR_STOP=1 -qc "ANALYZE"
echo "restored $dump into $target"
