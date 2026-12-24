# Hosting package

Everything needed to run RouteWise on one rented server, in `deploy/`. **Nothing is deployed.** No app code, screen, migration or app dependency changed. Steps for the server, and the message for the friend: [CHECKLIST.md](CHECKLIST.md).

## What is there
| Asked | File |
|---|---|
| Docker Compose | `compose.yaml`, `Dockerfile`. Image versions are pinned; Dependabot proposes updates weekly |
| Caddy HTTPS | `Caddyfile`. Certificates come and renew by themselves, http jumps to https |
| Production settings without secrets | `.env.example`: address, release, three secrets. Compose refuses to start while one is empty |
| Daily encrypted backup, 14 days | `backup.sh`, 02:30 in India |
| Restore | `restore.sh`, one command from the Mac |
| Nightly purge | `crontab`, 03:00 in India: the existing `cli purge` |
| Rollback, synthetic-data checklist, server details | Checklist sections 7, 4 and 1 |
| Check in CI | `smoke.sh`: starts the real package and tries it |

## Different from the request
**Web, API and Valhalla are one container, not three.** The API already serves the web pages with their security headers, and Valhalla is a library inside the API, not a server. Separate containers would need new app code. So three containers run: Caddy, app, PostgreSQL.

## Choices worth knowing
- **The server cannot open its own backups.** It has only the public half of the key; the private half stays with the owner. If that is lost, all backups are lost.
- **A restore cannot damage the live data**: the backup is loaded next to it, brought up to date and purged, and only then swapped in. The old data stays until it is deleted by hand.
- **Backups leave out sign-in sessions**, so a restore cannot bring back a login that was ended. Everybody signs in again.
- **Old backups are deleted only after a good new one.** If the job breaks, the last backups stay, also longer than 14 days, until it works again.
- The hosting points of the [security report](../security/REPORT.md) are built in: production mode, only Caddy trusted as proxy, no app or database port open, no customer text in the PostgreSQL or Caddy logs, database user without superuser rights.
- The database has no way to the internet. The app has one, for short map links.
- Address over IPv4 only: over IPv6 Docker can hide the visitor's address, and 20 wrong passwords by a stranger could then lock everybody out.

## Verification
There is no Docker on the Mac, so GitHub CI builds and starts the real package on every pull request, with throwaway secrets (about 2 minutes). 29 checks passed on 2026-12-24:
- **Start**: refuses without map tiles; migrations; http to https; security headers; API docs off; sign-in, and refusal from another site; Excel import; routing libraries load.
- **Closed**: only Caddy has public ports; the database user is no superuser; a visitor cannot invent an address.
- **Logs**: a customer name was imported, searched for, searched for while the app was down, and put into a failing database statement. It is in none of the three logs.
- **Nightly jobs**: the exact lines of the `crontab` ran. The backup is encrypted, a 15-day-old file is deleted, a 13-day-old one stays, and a failed backup deletes nothing.
- **Restore**: a wrong key and a damaged file change nothing; the right key brings the order back, removes later data and ends all sign-ins.
- **Rollback**: switching between two releases without building. Both were the same code under two names. Undoing a database change is covered by the existing migration tests (up, down, up), not in the containers.

## Not tested yet
Only the real server can show these; they are steps in the checklist:
1. A real certificate for the real address (CI uses a test certificate).
2. **Planning with the map tiles made on the Mac.** CI has no tiles, only a check that the routing libraries load.
3. Phones on mobile data, restart of the server, memory during planning, the first night of the jobs.

## Limits
1. **A failed nightly job tells nobody.** Look at `nightly.log` weekly.
2. **Up to 24 hours of changes are lost** when a backup is restored.
3. Backups lie on the same server until they are copied to the Mac (one command, by hand).
4. **Anybody with root on the server, and its provider, can read live customer data.** Provider snapshots may keep it longer than 14 days. To be decided before real customers.
5. An update takes the site away for some seconds. A planning run at that moment is reported as interrupted.
6. The sign-in limit counts by address, and mobile operators put many people behind one address.
