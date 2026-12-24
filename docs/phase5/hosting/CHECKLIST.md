# Hosting checklist (synthetic data only)

Use only made-up customers until the owner approves real ones (section 8). `SERVER` is the server's SSH name, `DOMAIN` the address riders open. Commands run on the server in `/opt/routewise/deploy`, unless the step says Mac.

## 1. Send this to the friend

> Please send me:
> 1. The server's **public IPv4 address**. Is it fixed?
> 2. The **output of the command below**.
> 3. **Provider, country, and until when it is paid.**
> 4. **What else runs on it?** RouteWise needs ports 80 and 443 for itself.
> 5. **A user for me** with `sudo`, login by SSH key only. I will send my public key.
> 6. **Open to the internet: TCP 80, 443 and 22**, in the server's firewall and in the provider's panel. Nothing else is needed.
> 7. **An address**: can you add a subdomain for me (an A record to the IPv4 address, no AAAA record)?
> 8. **Who else can log in** or has the provider account? Does the provider make **snapshots or disk backups**, and how long are they kept?
> 9. Are **automatic security updates** on, and may the server restart by itself?
>
> ```bash
> . /etc/os-release; echo "$PRETTY_NAME, $(uname -m), $(nproc) CPU"; free -h | head -2; df -h /; timedatectl | grep synchronized
> sudo ss -ltnp | grep -E ':(80|443) ' || echo "80 and 443 are free"
> docker version --format 'Docker {{.Server.Version}}'; docker compose version; docker info --format '{{.SecurityOptions}}'
> ip -4 addr | grep '10\.87\.45\.' || echo "address range is free"
> ```

| Needed | Minimum |
|---|---|
| System | Ubuntu 24.04 or Debian 12 or newer, 64-bit (x86_64 or aarch64) |
| Memory | 4 GB. Planning alone reached 1.35 GB in the step 2B benchmark |
| CPU, free disk | 2 cores, 20 GB |
| Docker | Engine 25 or newer with the compose plugin, from docs.docker.com. Not snap and not rootless: rootless hides visitors' addresses |
| Clock | `synchronized: yes`. Sessions and the 30-day purge trust it |

**Stop if** ports 80/443 are taken, the memory is under 4 GB, or the friend cannot say who has access.

## 2. Prepare (Mac)
- [ ] `ssh-keygen -t ed25519 -N '' -C routewise-backup -f ~/.ssh/routewise_backup`
- [ ] Save the file `~/.ssh/routewise_backup` in a password manager too. **Without it no backup can be opened.** It never goes onto the server.
- [ ] `dig +short DOMAIN` shows the server's address, and `dig +short AAAA DOMAIN` shows nothing.

## 3. Install
- [ ] Server:
```bash
sudo apt install -y age git
sudo usermod -aG docker "$USER"        # then log out and in again
sudo mkdir /opt/routewise && sudo chown "$USER" /opt/routewise
git clone https://github.com/satyamnirala187/RouteWise.git /opt/routewise
cd /opt/routewise/deploy
cp .env.example .env && chmod 600 .env
for k in ROUTEWISE_SECRET_KEY ROUTEWISE_DB_PASSWORD POSTGRES_PASSWORD; do sed -i "s/^$k=.*/$k=$(openssl rand -hex 32)/" .env; done
git rev-parse --short HEAD             # the value for ROUTEWISE_VERSION
nano .env                              # fill in ROUTEWISE_DOMAIN and ROUTEWISE_VERSION
```
- [ ] Mac, in the project folder: the map tiles (51 MB) and the public half of the backup key:
```bash
rsync -a spikes/valhalla/data/valhalla_tiles SERVER:/opt/routewise/deploy/
scp ~/.ssh/routewise_backup.pub SERVER:/opt/routewise/deploy/backup.pub
```
- [ ] Server:
```bash
docker compose build
docker compose up -d --wait db
docker compose run --rm app alembic upgrade head
docker compose up -d --wait
docker compose exec app python -m routewise_api.cli create-user --username admin1 --role admin
```
- [ ] Nightly jobs (backup 02:30, purge 03:00 in India, if the server's clock is on UTC): `(crontab -l 2>/dev/null; cat crontab) | crontab -`

## 4. Check with synthetic data
- [ ] Mac: make the test file with 8 made-up customers, `synthetic-orders.xlsx` (git-ignored):
```bash
cd services/api && .venv/bin/python -c "
import json, pathlib
from scripts.phone_setup import workbook
points = {p['id']: p for p in json.loads(pathlib.Path('../../tests/fixtures/public_locations_du_north.json').read_text())['locations']}
pathlib.Path('synthetic-orders.xlsx').write_bytes(workbook(points))"
```
- [ ] `https://DOMAIN` opens on a phone with **mobile data**, with a lock sign. `http://DOMAIN` jumps to https.
- [ ] Mac: `nc -vz -G 3 DOMAIN 5432` and `nc -vz -G 3 DOMAIN 8000` both fail.
- [ ] `docker compose logs app | grep login` shows the phone's own public address, not one starting with `10.` or `172.`.
- [ ] Admin: set Office (28.695077, 77.214746) and Warehouse (28.707497, 77.177752), add two test riders, import the file.
- [ ] **Make plan** works and shows road distances. This proves that the map tiles made on the Mac work on this server.
- [ ] During planning `docker stats --no-stream` shows memory to spare.
- [ ] Issue the routes. On the phone, the rider sees only their own stops; Navigate opens Google Maps.
- [ ] Complete one stop. Switch on flight mode, complete another, switch it off: Live shows both.
- [ ] `sudo reboot`: after a few minutes the site is back by itself.
- [ ] `docker compose logs | grep -c "Phone Customer"` shows `0`.
- [ ] The next morning `cat nightly.log` shows `backup done` and `purge done`.

## 5. Backup and restore
Every night one encrypted file is written to `deploy/backups/`; files older than 14 days are deleted after the next good backup. By hand: `./backup.sh`.

- [ ] **Copy them off the server** (Mac, at least weekly). If the server is lost, its own copies are lost too:
```bash
rsync -a SERVER:/opt/routewise/deploy/backups/ ~/RouteWise-backups/ && find ~/RouteWise-backups -name 'routewise-*' -mtime +14 -delete
```

**Restore** (Mac). Everything changed since the backup is lost, and everybody signs in again:
```bash
ssh SERVER ls /opt/routewise/deploy/backups
ssh SERVER /opt/routewise/deploy/restore.sh backups/routewise-TIME.dump.age < ~/.ssh/routewise_backup
```
A wrong key or a damaged file changes nothing. Afterwards:
1. Repeat password changes and deactivations made since the backup.
2. Check the app. The replaced data is still there as `routewise_before_TIME` (the script prints the name). To go back to it:
```bash
docker compose stop app
docker compose exec db psql -U postgres -c 'ALTER DATABASE routewise RENAME TO routewise_wrong'
docker compose exec db psql -U postgres -c 'ALTER DATABASE routewise_before_TIME RENAME TO routewise'
docker compose up -d --wait
```
3. **Delete the copy you do not need**; it holds customer details and the nightly purge does not reach it: `docker compose exec db dropdb -U postgres routewise_before_TIME`

**New server:** do section 3, copy a backup file into `deploy/backups/`, then restore it.

- [ ] Drill before real data: `./backup.sh`, complete one more stop, restore, and see that this stop is open again.

## 6. Update
```bash
grep VERSION .env; docker compose exec app alembic current    # write both down: they are needed to roll back
./backup.sh
git fetch && git checkout NEW
sed -i "s/^ROUTEWISE_VERSION=.*/ROUTEWISE_VERSION=NEW/" .env
docker compose build app
docker compose run --rm app alembic upgrade head
docker compose up -d --wait && docker compose restart caddy
```
The site is away for some seconds. Do not run `docker image prune -a`: it deletes the old release.

## 7. Roll back
`git diff --stat OLD NEW -- services/api/migrations` shows whether the update changed the database.

- **It shows nothing** (takes seconds, nothing is built, no data is lost):
```bash
git checkout OLD
sed -i "s/^ROUTEWISE_VERSION=.*/ROUTEWISE_VERSION=OLD/" .env
docker compose up -d --wait && docker compose restart caddy
```
- **It shows files:** first undo the database change while NEW is still set, then do the three lines above. This deletes whatever the new release stored in its new columns or tables:
```bash
docker compose stop app
docker compose run --rm app alembic downgrade OLD_REVISION
```
- **That fails, or data is damaged:** do the three lines above, then restore the backup made just before the update.

Switch everything off, keeping all data: `docker compose down`. **Never add `-v`**: it deletes the database.

## 8. Before real customers (owner decides)
- [ ] Every box above is ticked, including the restore drill.
- [ ] The owner accepts that anybody with root on this server, and the provider, can read live customer data. Backups are encrypted; the running database is not.
- [ ] The provider's snapshots are off, or deleted within 14 days.
- [ ] Start empty: `docker compose down -v`, delete `deploy/backups/`, make three new secrets (the `for` line of section 3), then continue in section 3 from `docker compose up -d --wait db`.
