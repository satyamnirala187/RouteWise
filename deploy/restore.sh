#!/usr/bin/env bash
# Replaces the live data with a backup. Started on the owner's Mac, so the private key is never stored on the server:
#   ssh SERVER /opt/routewise/deploy/restore.sh backups/routewise-....dump.age < ~/.ssh/routewise_backup
# The backup is loaded next to the live database first: a wrong key or a damaged file changes nothing.
set -euo pipefail
cd "$(dirname "$0")"
sql() { docker compose exec -T db psql -U postgres -v ON_ERROR_STOP=1 -qc "$1" </dev/null; }
old="routewise_before_$(date -u +%Y%m%d%H%M%S)"

sql "DROP DATABASE IF EXISTS routewise_restore"
sql "CREATE DATABASE routewise_restore OWNER routewise_app"
age -d -i - "$1" | docker compose exec -T db pg_restore -U postgres -d routewise_restore --no-owner --role=routewise_app --single-transaction
# Bring an older backup up to date, and delete again what the 30-day purge had already deleted.
docker compose run --rm -T app sh -ec 'export DATABASE_URL="${DATABASE_URL}_restore"; alembic upgrade head; python -m routewise_api.cli purge' </dev/null

trap 'docker compose up -d --wait app </dev/null' EXIT   # whatever happens from here, the app starts again
docker compose stop app
sql "ALTER DATABASE routewise RENAME TO $old"
sql "ALTER DATABASE routewise_restore RENAME TO routewise"
echo "restored $1. The replaced data is still there as $old: delete it after checking (see the checklist)."
