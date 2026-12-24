#!/bin/bash
# Runs once, on an empty database volume. The app gets its own user, which is not a superuser.
set -euo pipefail
psql -v ON_ERROR_STOP=1 -U postgres -v password="$ROUTEWISE_DB_PASSWORD" <<'SQL'
CREATE ROLE routewise_app LOGIN PASSWORD :'password';
CREATE DATABASE routewise OWNER routewise_app;
SQL
