# RouteWise on your server

Follow the steps in order. It takes about 30 minutes. Everything runs on your server; nothing else has to be rented.

**Use made-up customers only, until Satty says otherwise.**

## You need
| | |
|---|---|
| Server | Ubuntu 24.04 or Debian 12 or newer, 64-bit, 2 GB memory, 10 GB free disk. Nothing else on it needs much memory |
| Ports | **80 and 443** free, and open to the internet in the provider's panel too. Port 22 for you |
| Address | A domain or subdomain with an **A record** to the server's IPv4 address and **no AAAA record** |
| From Satty | One line that starts with `ssh-ed25519`, Satty's public key |

## 1. Prepare the server
Log in as root: `ssh root@SERVER`. If your server only lets you in with another name, do this once as that user, and then log in as root:
```
sudo mkdir -p /root/.ssh && sudo cp ~/.ssh/authorized_keys /root/.ssh/authorized_keys
```
Then, as root:
```bash
apt-get update && apt-get install -y age ca-certificates cron curl git openssl
curl -fsSL https://get.docker.com | sh
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
```
If the server already has swap (`swapon --show`), leave out the last two lines.

Check three things:
```
ss -ltn | grep -E ':(80|443) '     shows nothing
getent ahosts YOUR-ADDRESS         shows only the server's IPv4 address
timedatectl                        shows "synchronized: yes"
```

## 2. Install
Put in your address, without `https://`, and Satty's line between the quotes.
```bash
git clone https://github.com/satyamnirala187/RouteWise.git /opt/routewise
cd /opt/routewise/deploy
./setup.sh YOUR-ADDRESS 'ssh-ed25519 ...'
```
This makes all passwords and keys on the server, builds and starts RouteWise with the Delhi map inside, creates the admin account and switches on the nightly jobs. At the end it shows the admin password. If it stops with an error, run the same line again.

Now `https://YOUR-ADDRESS` opens with a lock sign. The first time, the certificate can take a minute.

## 3. Send back to Satty
On your own computer:
```
scp root@SERVER:/opt/routewise/deploy/handover.age .
scp root@SERVER:/opt/routewise/deploy/backup.key routewise-backup.key
```
1. **Send Satty the file `handover.age`.** It holds the RouteWise link, the admin login and a copy of the backup key. Only Satty can open it, so email or WhatsApp is fine. Never send `backup.key`, `.env` or a password itself, and never put them on GitHub.
2. Keep `routewise-backup.key` in your password manager. **Without this key no backup can be opened.**
3. When Satty confirms that the file opens, delete both from the server: `rm /opt/routewise/deploy/{backup.key,backup.key.pub,handover.age}`

## 4. Test with made-up orders
On the server, make a file with 8 orders at public places. Then copy it to your computer.
```bash
cd /opt/routewise/deploy
docker compose exec -T app python - 8 < test_orders.py > test-orders.xlsx
```
- [ ] The site opens on a phone with **mobile data**. `http://` jumps to `https://`.
- [ ] **Office & riders:** set Office `28.695077, 77.214746` and Warehouse `28.707497, 77.177752`. Add two test riders.
- [ ] **Import orders** with the file: 8 orders, none to fix.
- [ ] **Round setup:** add both riders with capacity 4. Each rider logs in on a phone, chooses **Last stop** and presses **Confirm destination**. Reload the page: both are "Ready".
- [ ] **Make plan** shows two routes with km. **Issue routes**: each phone shows its own 4 customers.
- [ ] One rider completes a stop. Then airplane mode on, complete another, airplane mode off: **Live** shows both.
- [ ] `docker compose logs app | grep login` shows the phones' public addresses, not one that starts with `10.` or `172.`
- [ ] `docker compose logs | grep -c "Test Customer"` shows `0`.
- [ ] Do the restore in step 6 once. A stop completed after the backup is open again.
- [ ] `reboot`. After some minutes the site is back by itself.
- [ ] The next morning, `cat nightly.log` shows `backup done` and `purge done`.

Tell Satty which boxes are ticked and what was different.

## 5. Every week
- [ ] `cat /opt/routewise/deploy/nightly.log`: a `backup done` and a `purge done` for every night. A failed job tells nobody.
- [ ] Copy the backups to your computer, because the server's own copies are lost with the server:
```
rsync -a root@SERVER:/opt/routewise/deploy/backups/ RouteWise-backups/ && find RouteWise-backups -name 'routewise-*' -mtime +14 -delete
```

**What runs at night:** 21:00 an encrypted backup, kept 14 days. 21:30 the purge: it deletes the customer details of rounds that were finished 30 days ago, and delivery photos after 15 days. Times are the server's clock; 21:00 UTC is 02:30 in India.

## 6. Backup and restore
**Backup now:** `cd /opt/routewise/deploy && ./backup.sh`

**Restore**, from your own computer, where the key is. Everything changed since that backup is lost, and everybody logs in again:
```
ssh root@SERVER ls /opt/routewise/deploy/backups
ssh root@SERVER /opt/routewise/deploy/restore.sh backups/routewise-TIME.dump.age < routewise-backup.key
```
A wrong key or a damaged file changes nothing. Afterwards:
1. Repeat password changes and deactivated riders since the backup.
2. Look at the app. The replaced data is still there; the script prints its name, `routewise_before_TIME`. To go back to it:
```
cd /opt/routewise/deploy && docker compose stop app
docker compose exec db psql -U postgres -c 'ALTER DATABASE routewise RENAME TO routewise_wrong'
docker compose exec db psql -U postgres -c 'ALTER DATABASE routewise_before_TIME RENAME TO routewise'
docker compose up -d --wait
```
3. **Delete the copy you do not need.** It holds customer details, and the purge does not reach it: `docker compose exec db dropdb -U postgres routewise_before_TIME`

**New server:** do steps 1 to 3 there, copy a backup into `deploy/backups/`, and restore it with the **old** key.

## 7. Update
Only when Satty names a version, and never during a round. `NEW` is that version. The site is away for some seconds.
```
cd /opt/routewise/deploy
grep VERSION .env; docker compose exec app alembic current     # write both down: OLD and OLD_REVISION
./backup.sh
git fetch && git checkout NEW
sed -i "s/^ROUTEWISE_VERSION=.*/ROUTEWISE_VERSION=NEW/" .env
docker compose build app && docker builder prune -af
docker compose run --rm app alembic upgrade head
docker compose up -d --wait && docker compose restart caddy
```
Do not run `docker image prune -a`: it deletes the old version.

## 8. Roll back
`git diff --stat OLD NEW -- services/api/migrations` shows whether the update changed the database.

- **It shows nothing.** Takes seconds, no data is lost:
```
git checkout OLD
sed -i "s/^ROUTEWISE_VERSION=.*/ROUTEWISE_VERSION=OLD/" .env
docker compose up -d --wait && docker compose restart caddy
```
- **It shows files.** First undo the database change, while NEW is still set. What the new version stored in new columns is lost. Then do the three lines above:
```
docker compose stop app
docker compose run --rm app alembic downgrade OLD_REVISION
```
- **That fails, or data is damaged.** Do the first three lines, then restore the backup from just before the update.

## 9. If something is wrong
| | |
|---|---|
| Site does not open | `docker compose ps`, then `docker compose logs --tail 50 caddy app`. No certificate: port 80 or the A record |
| Admin password lost | `docker compose exec app python -m routewise_api.cli set-password --username admin` |
| Address range 10.87.45.x is already used | Change it in all three places in `compose.yaml` |
| Switch RouteWise off, keep all data | `docker compose down`. **Never add `-v`**: it deletes the database |

## 10. Before real customers (Satty decides)
- [ ] Every box in step 4 is ticked, and the [rehearsal](../docs/phase5/pilot/REHEARSAL.md) has passed.
- [ ] Satty has opened `handover.age`, and `backup.key` is deleted from the server.
- [ ] The provider's snapshots are off, or deleted within 14 days. They hold customer details that are not encrypted.
- [ ] Start empty: `docker compose down -v`, `rm -rf .env backups backup.key* backup.pub handover.age`, then step 2 from `./setup.sh`, and step 3.

Map data © OpenStreetMap contributors, ODbL.
