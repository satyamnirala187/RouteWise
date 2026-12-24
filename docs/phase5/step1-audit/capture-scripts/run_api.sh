#!/usr/bin/env bash
cd /Users/satyamnirala/Projects/RouteWise
set -a; . ./.env; set +a
export DATABASE_URL="${DATABASE_URL%/*}/routewise_audit"
export ROUTEWISE_ENV=development ROUTEWISE_COOKIE_SECURE=false ROUTEWISE_RESOLVE_SHORT_LINKS=false
export ROUTEWISE_ALLOWED_ORIGINS="http://localhost:5199"
exec services/api/.venv/bin/uvicorn --factory routewise_api.main:get_app --app-dir services/api --host 127.0.0.1 --port 8030 --log-level warning --no-access-log
