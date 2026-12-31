# Hosting package

Everything needed to run RouteWise on one server with 2 GB memory, in `deploy/`. RouteWise is deployed for **synthetic-data testing only**, not for real customers (owner, 2026-12-31). The friend hosts it himself, with full access (owner, 2026-12-24). His only document: [deploy/README.md](../../../deploy/README.md). Measured: [benchmark on a 2 GB server](BENCHMARK-2GB.md).

## Your part (Satty)
**1. Before the friend starts**, on the Mac. The first line makes a key that opens the handover file; it stays on the Mac. The second shows its public half:
```bash
ssh-keygen -t ed25519 -N '' -C satty -f ~/.ssh/routewise_handover
cat ~/.ssh/routewise_handover.pub
```
Send the friend this message, with that line filled in:

> Please set up RouteWise on your server with this page: https://github.com/satyamnirala187/RouteWise/blob/main/deploy/README.md
> In step 2, put this line between the quotes: `ssh-ed25519 ...`
> When it runs, send me the file `handover.age` from step 3. Please send no passwords or other files.

**2. When `handover.age` arrives**, on the Mac. The first line gets the program that opens it:
```bash
cd ~/Downloads && curl -fsSL https://github.com/FiloSottile/age/releases/download/v1.4.0/age-v1.4.0-darwin-arm64.tar.gz | tar -xz
./age/age -d -i ~/.ssh/routewise_handover handover.age
```
It shows the RouteWise link, the admin login and the backup private key. A warning about quantum computers can be ignored.
- [ ] Save the whole text in your password manager, then delete `handover.age`.
- [ ] Log in with it.
- [ ] Tell the friend that it worked, so that he deletes the key from the server.

## What is there
| | |
|---|---|
| Installation in one command, all secrets made on the server | `setup.sh` |
| Compose, image with the Delhi map inside | `compose.yaml`, `Dockerfile`, `map-tiles.tar.xz` (12 MB) |
| HTTPS | `Caddyfile`. Certificates come and renew by themselves |
| Settings without secrets | `.env.example`, filled in by `setup.sh` |
| Encrypted backup, 14 days; restore; nightly purge | `backup.sh`, `restore.sh`, `crontab` |
| Made-up orders for the test | `test_orders.py` |
| Checks | `smoke.sh` on every pull request; `benchmark/` when planning or hosting changes |

## Choices worth knowing
- **The map is in the repository and in the image.** Cutting Delhi out of the map of India needs 2.0 GB memory and 10 minutes, too much for this server. It is public OpenStreetMap data from 11 October 2026. New roads appear only when somebody builds it again.
- **Secrets reach you encrypted.** `handover.age` can only be opened with the key on your Mac, so it may travel by WhatsApp or email. `setup.sh` refuses a wrong public key before it makes anything.
- **The backup key is made on the server and must leave it.** Until the friend deletes it there, somebody who breaks into the server can also open the backups. `setup.sh` refuses to run again after that, because a second key would make old backups useless.
- **Web, API and routing are one container** (accepted for the pilot).
- A restore cannot damage the live data: the backup is loaded next to it and swapped in only when it is complete. Backups contain no sign-ins, so everybody logs in again.
- Old backups are deleted only after a good new one.
- The hosting points of the [security report](../security/REPORT.md) are built in: production mode, only Caddy is trusted as proxy, no app or database port is open, no customer text in the logs, the app's database user has no superuser rights.

## Changed in the app
Three small changes, all measured in the [benchmark](BENCHMARK-2GB.md): road costs as a table inside the solver, a check that lets web requests through while it runs, and a shorter turn for each thread. No screen, rule or database change. The routes are the same as before.

## Checked
- **CI, on every pull request** (`smoke.sh`): installation with `setup.sh`, also twice in a row and with a wrong key; the handover file is opened and its key matches; https, sign-in, Excel import, road distance on the Delhi map; only Caddy has public ports; no customer name in any log; backup, purge, restore with a right key, a wrong key and a damaged file; switch between two versions and back.
- **A fresh Ubuntu 24.04 machine with 2 GB**: steps 1 and 2 of the README, command by command, then whole rounds, an update build and a restart.
- **On this Mac**: opening a handover file, and refusal with another key.

## Not checked
Only the real server can show these. They are boxes in the README:
1. A real address with a real certificate, and phones on mobile data.
2. The first night of the jobs.
3. Debian, and processors of the ARM type (`aarch64`).

## Limits
1. **A failed nightly job tells nobody.** Weekly look at `nightly.log`.
2. A restore loses up to 24 hours of changes.
3. Backups lie on the same server until somebody copies them.
4. **The friend and his provider can read live customer data.** Full access is approved; provider snapshots must be off before real customers.
5. An update takes the site away for some seconds, and a plan being made at that moment is reported as interrupted.
