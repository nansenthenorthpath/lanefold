#!/usr/bin/env sh
# Writes a compressed PostgreSQL dump of the running compose stack to backups/.
# Usage: scripts/backup.sh [output-directory]
set -eu

directory="${1:-backups}"
mkdir -p "$directory"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
target="$directory/lanefold-$stamp.sql.gz"

docker compose exec -T db sh -c 'pg_dump --no-owner --clean --if-exists -U "$POSTGRES_USER" "$POSTGRES_DB"' | gzip -9 > "$target"

if [ ! -s "$target" ]; then
  rm -f "$target"
  echo "Backup failed: the dump is empty" >&2
  exit 1
fi
echo "Backup written to $target"
