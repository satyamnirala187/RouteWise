#!/usr/bin/env bash
# CI only: starts the real package with throwaway secrets and tries what the README promises, with its own commands.
# Planning a whole round on a 2 GB server: benchmark/vm.sh.
set -euo pipefail
cd "$(dirname "$0")"
[ ! -e .env ] || { echo "refusing: deploy/.env exists, so this is a real installation"; exit 1; }
export COMPOSE_PROJECT_NAME=routewise-smoke   # never the volumes of a real installation
site=https://localhost
trap 'echo "FAILED at line $LINENO"; docker compose ps -a; docker compose logs --tail 40; ss -ltnp | grep -E ":(80|443) " || true' ERR

ok() { echo "ok: $*"; }
is() { [ "$2" = "$3" ] || { echo "$1: expected '$3', got '$2'"; return 1; }; ok "$1"; }
absent() { ! grep -qF -- "$2" <<<"$3" || { echo "$1: found '$2'"; return 1; }; ok "$1"; }
code() { curl -sSk --max-time 15 -o /dev/null -w '%{http_code}' "$@"; }
login() { code -H "Origin: ${3:-$site}" -H 'Content-Type: application/json' -d "{\"username\":\"$1\",\"password\":\"$2\"}" $site/api/auth/login; }
sql() { docker compose exec -T db psql -U postgres -tAc "$1" "${2:-routewise}" </dev/null; }
create_admin() { docker compose exec -T app python -m routewise_api.cli create-user --username "$1" --role admin <<<"$password"; }

# --- Install, exactly as the README says, and open the handover file as Satty does
ssh-keygen -q -t ed25519 -N '' -f /tmp/satty
if ./setup.sh localhost 'ssh-ed25519 wrong' 2>/dev/null; then echo "accepted a wrong key"; false; fi
[ ! -e .env ]; ok "a wrong key from Satty stops before anything is made"
./setup.sh localhost "$(cat /tmp/satty.pub)" >/tmp/setup.log
./setup.sh localhost "$(cat /tmp/satty.pub)" >/tmp/setup.log   # started again: must repair, not break
is "secrets are readable by root only" "$(stat -c %a .env backup.key handover.age | sort -u)" 600
age -d -i /tmp/satty handover.age >/tmp/handover
password="$(sed -n 's/^Password: //p' /tmp/handover)"
sed -n '/^-----BEGIN/,/^-----END/p' /tmp/handover >/tmp/backup_key && chmod 600 /tmp/backup_key
is "the handover holds the backup key" "$(ssh-keygen -y -f /tmp/backup_key | cut -d' ' -f2)" "$(cut -d' ' -f2 backup.pub)"
is "nightly jobs are switched on once" "$(crontab -l | grep -c /opt/routewise/deploy)" 2
rm backup.key backup.key.pub handover.age
if ./setup.sh localhost "$(cat /tmp/satty.pub)"; then echo "made a second backup key"; false; fi; ok "a finished installation is not set up again"
first="$(sed -n 's/^ROUTEWISE_VERSION=//p' .env)"

# --- HTTPS, headers, sign-in
is "http goes to https" "$(curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' http://localhost/x)" "308 https://localhost/x"
is "health" "$(curl -sSk $site/api/health)" '{"ok":true}'
page="$(curl -sSk -D - $site/)"
for part in '^strict-transport-security:' '^content-security-policy:' '<div id="root"'; do grep -qi "$part" <<<"$page"; done; ok "the web page, with security headers"
is "API docs are off" "$(code $site/api/docs)" 404
is "sign-in" "$(login admin "$password")" 200
is "sign-in from another site is refused" "$(login admin "$password" https://evil.example)" 403
docker compose exec -T app python -c '
import ortools.constraint_solver.pywrapcp
from routewise_api.routing.domain import Location
from routewise_api.routing.matrix.valhalla_local import ValhallaLocalProvider
places = [Location("office", "", 28.695077, 77.214746), Location("warehouse", "", 28.707497, 77.177752)]
assert 3000 < ValhallaLocalProvider("/tiles", max_locations=2).compute(places, places, "motorcycle").cost("office", "warehouse") < 9000' </dev/null; ok "road distance on the Delhi map"

# --- An Excel import, through caddy and into the read-only container
docker compose exec -T app python -c "
import io, openpyxl, sys
wb = openpyxl.Workbook()
wb.active.append(['Name', 'Product', 'Contact', 'Location', 'Delivery Instructions', 'Quantity', 'Place'])
wb.active.append(['Secretname', 'Parcel', '0000000001', 'https://www.google.com/maps?q=28.683259,77.207101', None, 1, 'A'])
out = io.BytesIO(); wb.save(out); sys.stdout.buffer.write(out.getvalue())" </dev/null >/tmp/orders.xlsx
curl -sSk -o /dev/null -c /tmp/jar -H "Origin: $site" -H 'Content-Type: application/json' -d "{\"username\":\"admin\",\"password\":\"$password\"}" $site/api/auth/login
admin=(-sSk -b /tmp/jar -H "Origin: $site" -H "X-CSRF-Token: $(curl -sSk -b /tmp/jar $site/api/auth/session | jq -r .csrf_token)")
import="$(curl "${admin[@]}" -F 'file=@/tmp/orders.xlsx;type=application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' $site/api/admin/imports | jq -r .id)"
curl "${admin[@]}" -o /dev/null -X POST "$site/api/admin/imports/$import/commit"
is "Excel import" "$(sql "SELECT count(*) FROM orders WHERE customer_name = 'Secretname'")" 1

docker compose exec -T app python - 8 <test_orders.py >/tmp/test-orders.xlsx
is "the README's test file" "$(python3 -m zipfile -l /tmp/test-orders.xlsx | grep -c worksheets/sheet1.xml)" 1

# --- What must not be reachable or logged
is "only caddy has public ports" "$(docker ps --filter label=com.docker.compose.project=$COMPOSE_PROJECT_NAME --format '{{.Label "com.docker.compose.service"}} {{.Ports}}' | grep -- '->' | cut -d' ' -f1)" caddy
is "the app's database user is no superuser" "$(sql "SELECT rolsuper FROM pg_roles WHERE rolname = 'routewise_app'")" f
code -H 'X-Forwarded-For: 203.0.113.9' "$site/api/admin/history?q=Secretname" >/dev/null
log="$(docker compose logs app)"
grep -q 'GET /api/admin/history' <<<"$log"; absent "a visitor cannot invent an address" 203.0.113.9 "$log"
absent "the app sees the visitor, not caddy" 10.87.45.2 "$(grep /api/admin/history <<<"$log")"
docker compose stop app
is "while the app is down" "$(code "$site/api/admin/history?q=Secretname")" 502
docker compose start app && docker compose up -d --wait
if sql "INSERT INTO orders (customer_name) VALUES ('Secretname')" 2>/dev/null; then echo "stored half an order"; false; fi
log="$(docker compose logs)"
grep -q '^db.*ERROR: .*null value' <<<"$log"
grep -q '^caddy.*/api/admin/history' <<<"$log"; absent "a customer name is in no log" Secretname "$log"

# --- Nightly jobs, exactly the lines of the crontab
ssh-keygen -q -t ed25519 -N '' -f /tmp/wrong_key
mkdir -p backups
touch -d '15 days ago' backups/routewise-old.dump.age
touch -d '13 days ago' backups/routewise-recent.dump.age
mv backup.pub /tmp/backup.pub
if ./backup.sh; then echo "backup without a key"; false; fi
[ -e backups/routewise-old.dump.age ]; ok "a failed backup deletes nothing"
mv /tmp/backup.pub backup.pub
grep '^[0-9]' crontab | cut -d' ' -f6- | while read -r job; do sh -c "$job" </dev/null; done
cat nightly.log
grep -q 'backup done' nightly.log; grep -q 'purge done: 0' nightly.log; ok "backup and purge run"
[ ! -e backups/routewise-old.dump.age ]; [ -e backups/routewise-recent.dump.age ]; ok "14 days are kept, older ones deleted"
backup="$(ls backups/routewise-2*.dump.age)"
is "the backup is encrypted" "$(head -1 "$backup")" age-encryption.org/v1

# --- Restore
create_admin smoke_later
if ./restore.sh "$backup" </tmp/wrong_key; then echo "restored with a wrong key"; false; fi
is "a wrong key changes nothing" "$(login smoke_later "$password")" 200
head -c 3000 "$backup" >backups/damaged.age
if ./restore.sh backups/damaged.age </tmp/backup_key; then echo "restored a damaged file"; false; fi
is "a damaged backup changes nothing" "$(login smoke_later "$password")" 200
./restore.sh "$backup" </tmp/backup_key
is "old sign-ins are not restored" "$(sql 'SELECT count(*) FROM sessions')" 0
is "data from the backup is back" "$(login admin "$password") $(sql "SELECT count(*) FROM orders WHERE customer_name = 'Secretname'")" "200 1"
is "later data is gone" "$(login smoke_later "$password")" 401
is "the replaced data is kept" "$(sql "SELECT count(*) FROM pg_database WHERE datname LIKE 'routewise_before_%'")" 1

# --- Update and roll back
docker tag "routewise:$first" routewise:second
for v in second "$first"; do
  sed -i "s/^ROUTEWISE_VERSION=.*/ROUTEWISE_VERSION=$v/" .env
  docker compose up -d --wait
  is "running release" "$(docker compose ps app --format '{{.Image}}')" "routewise:$v"
  is "sign-in on it" "$(login admin "$password")" 200
done
echo "all checks passed"
