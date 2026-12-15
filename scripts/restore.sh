#!/usr/bin/env sh
# Restores a dump made by scripts/backup.sh into the running compose stack.
# The dump replaces the current data, so the script asks before it starts.
# Usage: scripts/restore.sh backups/lanefold-<stamp>.sql.gz [--yes]
set -eu

file="${1:-}"
if [ -z "$file" ] || [ ! -f "$file" ]; then
  echo "Usage: scripts/restore.sh <dump.sql.gz> [--yes]" >&2
  exit 2
fi

if [ "${2:-}" != "--yes" ]; then
  printf 'This replaces all current data with %s. Type "restore" to continue: ' "$file"
  read -r answer
  [ "$answer" = "restore" ] || { echo "Cancelled"; exit 1; }
fi

docker compose stop api worker >/dev/null 2>&1 || true
gunzip -c "$file" | docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" "$POSTGRES_DB"'
docker compose up -d api worker
echo "Restored from $file"
