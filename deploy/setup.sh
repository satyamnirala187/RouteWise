#!/usr/bin/env bash
# First installation, as root:   ./setup.sh ADDRESS 'PUBLIC KEY FROM SATTY'
# Makes all secrets on this server, starts RouteWise, switches on the nightly jobs, and writes handover.age for Satty.
# If a step fails, start it again: it keeps the secrets it has already made.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
usage="usage: ./setup.sh ADDRESS 'PUBLIC KEY FROM SATTY'"
address="${1:?$usage}" satty="${2:?$usage}"
# A new key would make the backups unreadable for the people who hold the old one.
if [ -e backup.pub ] && [ ! -e backup.key ]; then echo "Already installed, and the backup key was handed over. To update, see README.md."; exit 1; fi
age -r "$satty" </dev/null >/dev/null   # a wrong key stops here, before anything is made

if [ ! -e .env ]; then
  sed "s/^ROUTEWISE_DOMAIN=.*/ROUTEWISE_DOMAIN=$address/; s/^ROUTEWISE_VERSION=.*/ROUTEWISE_VERSION=$(git rev-parse --short HEAD)/" .env.example >.env.new
  for k in ROUTEWISE_SECRET_KEY ROUTEWISE_DB_PASSWORD POSTGRES_PASSWORD; do sed -i "s/^$k=.*/$k=$(openssl rand -hex 32)/" .env.new; done
  mv .env.new .env
fi
[ -e backup.key ] || ssh-keygen -q -t ed25519 -N '' -C routewise-backup -f backup.key
cp backup.key.pub backup.pub

docker compose build
docker builder prune -af >/dev/null   # more than half of the disk space, and only useful for the next build
docker compose up -d --wait db
docker compose run --rm -T app alembic upgrade head </dev/null
docker compose up -d --wait

password="$(openssl rand -hex 12)"
account() { docker compose exec -T app python -m routewise_api.cli "$@" <<<"$password"; }
account create-user --username admin --role admin || account set-password --username admin   # the second one: started again

{ crontab -l 2>/dev/null | grep -v /opt/routewise/deploy || true; cat crontab; } | crontab -

age -r "$satty" -o handover.age <<EOF
RouteWise: https://$address
Admin login: admin
Password: $password

Backup private key. Without it no backup can be opened:
$(cat backup.key)
EOF
echo
echo "RouteWise runs: https://$address"
echo "Admin login: admin   Password: $password"
echo "Next: README.md, step 3."
