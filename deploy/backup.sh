#!/usr/bin/env bash
# Encrypted backup, kept 14 days. Only the owner's private key opens it, and that key is not on this server.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
mkdir -p backups
file="backups/routewise-$(date -u +%Y%m%dT%H%M%SZ).dump.age"
# Without sessions: a restored backup must not bring back a login that was ended since.
docker compose exec -T db pg_dump -U postgres -Fc --exclude-table-data=sessions routewise | age -R backup.pub -o "$file.part"
mv "$file.part" "$file"
# Only reached after a good backup, so a broken job never deletes the last ones. One hour less than 14 days, because no two runs take equally long.
find backups -name 'routewise-*' -mmin +$((14 * 24 * 60 - 60)) -delete
echo "$(date -u +%FT%TZ) backup done: $file, $(du -h "$file" | cut -f1)"
