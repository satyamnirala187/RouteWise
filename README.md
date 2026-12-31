# RouteWise

A mobile-first delivery-routing PWA for a small startup: Excel import → rider configuration → endpoint confirmation → road-based multi-rider routes → simple delivery updates. Scope, workflow and plans are in [`docs/source`](docs/source/START-HERE.md).

## Status

- **Deployed for testing with synthetic data only.** Not in real production use and not production-ready. No real customer data goes into it until the owner approves real customers.
- **The pilot has not started.** It needs every point under "Start only when" in the [pilot criteria](docs/phase5/pilot/PILOT-CRITERIA.md) and the owner's go: 3 rounds, 2 riders, 10 to 20 orders per round, compared with 3 normal rounds measured first. It stops at once if the app shows a wrong place or somebody else's customer, if a status is lost, doubled or changes by itself, or if a stranger gets onto the server or customer details turn up outside the app ([stop rules](docs/phase5/pilot/STOP-RULES.md)).
- **Works without a connection**, once the rider has opened the route online: reading their own saved route for up to 18 hours, and marking orders Completed, Customer unavailable, Postponed or Pending again. Each change is stored on the phone, sent when the server can be reached while the app is open, and applied once ([saved route](docs/phase5/step2a/REPORT.md), [queued changes](docs/phase5/step2b/REPORT.md)).
- **Needs a connection:** logging in, new or changed routes, **Recalculate my route** and all admin pages. If the office changed an order in the meantime, the server's version stays and the rider sees "Not saved" with Retry. Clearing the browser's data deletes changes that were not sent yet.
- **Tested so far:** offline use in Chromium with the server really stopped. No offline check on a real phone is recorded here yet, and neither is a GPS recalculation inside the delivery area on the current screens ([phone check](docs/phase5/PHONE-CHECK-M8-2026-12-23.md)).
- Delivery area: DU North Campus, Delhi; budget ₹0.

**Accepted so far:** Phase 0 accepted for local development on 13 Oct 2026 (`2a34226`, [record](docs/phase0/OWNER-ACCEPTANCE-2026-10-13.md)). **Phase 1 (foundation, secure sign-in, Excel import) accepted for local development on 13 Oct 2026** (`fcac55e`, [record](docs/phase1/OWNER-ACCEPTANCE-2026-10-13.md), [report](docs/phase1/PHASE1-REPORT.md)). **Phase 2 (routing and multi-rider constraints) accepted for local development on 19 Oct 2026** (`41b37f8`, [record](docs/phase2/OWNER-ACCEPTANCE-2026-10-19.md), [report](docs/phase2/PHASE2-REPORT.md)). **Phase 3 (rider screens) accepted for local development on 19 Oct 2026** ([record](docs/phase3/OWNER-ACCEPTANCE-2026-10-19.md), [report](docs/phase3/PHASE3-REPORT.md)): the rider delivery view with call and Google Maps navigation links (3A, `2b52cbc`), riders' own delivery-status updates (3B, `e2139c1`) and clearer delivery cards, with owner-reported phone results on a OnePlus Nord 5 with Chrome ([results](docs/phase3/PHONE-TEST-RESULTS.md)). **Phase 4 (quick call, rerouting, shared stops) accepted for local development on 28 Oct 2026** ([record](docs/phase4/OWNER-ACCEPTANCE-2026-10-28.md), [plan](docs/phase4/IMPLEMENTATION-PLAN.md)): the next-customer quick call ([4A](docs/phase4/STEP-4A-REPORT.md)); a rider's own rerouting ([4B](docs/phase4/STEP-4B-REPORT.md)) with the rider screens for explicit starting points and a one-shot device location that is never stored ([4D](docs/phase4/STEP-4D-REPORT.md)); and same-building stop grouping ([4C](docs/phase4/STEP-4C-REPORT.md)) with one Navigate per shared stop. Owner-reported Android phone results, including real GPS, are kept separate from the automated tests, which use mocked geolocation ([results](docs/phase4/PHONE-TEST-RESULTS.md)). The limits and grouping rule in 4B and 4C remain provisional defaults, not approved product decisions, and one early backend failure stays unidentified and unreproduced. **Phase 5 is in progress.** Merged so far: the offline app shell ([5A-1](docs/phase5/STEP-5A1-REPORT.md)), the saved route and queued status changes, the 30-day customer-data purge ([report](docs/phase5/retention/REPORT.md)), the hosting package ([report](docs/phase5/hosting/REPORT.md)) and the pilot pack. The source is public for review ([security policy](SECURITY.md), [security review](docs/SECURITY-REVIEW.md), [recheck before hosting](docs/phase5/security/REPORT.md)).

## Layout

```text
docs/source/        verbatim copy of the project documentation package (do not edit here)
docs/phase0/        Phase 0 report, owner acceptance, evidence (historical and accepted baseline)
docs/phase1/        Phase 1 report, owner acceptance, screenshots, evidence
docs/phase2/        Phase 2 plan, step reports and owner acceptance (accepted 19 Oct 2026 for local development)
docs/phase3/        Phase 3 step reports, evidence and screenshots (accepted 19 Oct 2026 for local development)
docs/DEVELOPMENT.md how to run the app locally
apps/web/           React + TypeScript + Tailwind frontend (Vite)
deploy/             hosting package (Docker Compose, HTTPS, backup, restore), see docs/phase5/hosting/
services/api/       FastAPI backend, Alembic migrations, tests
scripts/            local PostgreSQL (dev-db.sh) and browser tests (e2e.sh)
spikes/routing/     Phase 0 routing spike (Python 3.14, OR-Tools) — not production code
spikes/valhalla/    local Valhalla build scripts (data/ is git-ignored)
tests/fixtures/     public fixtures: DU North Campus (current) and Bengaluru (historical), recorded real matrices
```

## Run it

- The app (Phase 1): see [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).
- The Phase 0 routing spike: `cd spikes/routing && ./run_phase0.sh` (offline; see [ENVIRONMENT.md](docs/phase0/ENVIRONMENT.md)).

## Rules

- Road data © OpenStreetMap contributors (ODbL); show this attribution wherever routes or maps appear.
- Never commit secrets, real customer data, real home addresses or provider content that the provider's terms do not let us store. Use `.env` (git-ignored); `.env.example` lists variable names only.
- Synthetic or straight-line distances are always labelled as such, and never presented as road results.
- Paid map services are activated only with the owner's explicit approval and a spending cap.
