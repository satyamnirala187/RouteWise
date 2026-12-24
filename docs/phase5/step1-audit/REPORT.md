# RouteWise Step 1 audit: current app and Phase 5A-1 branch

Audit only. No application code, dependency, branch, PR or commit was changed. All data is synthetic (public DU North Campus OpenStreetMap points; names "Audit Customer N"). Credentials were random, kept outside the repo, and never printed.

Date of audit: 21 Dec 2026. Prepared by Claude Code.

## 1. Repo and branch state (recorded before anything ran)

| Item | Value |
|---|---|
| Checked-out branch | `deps/react-router-8.5.3` at `260ccb1` (not `main`) |
| Working tree | clean except untracked `apps/web/.e2e-dist/` (pre-existing browser-test build dir). This audit adds untracked `docs/phase5/step1-audit/` |
| `origin/main` | `626c30d` (PR #16 merge). Matches the "current main is 626c30d" in the brief |
| Local `main` | `4609df5`, **7 commits behind `origin/main`**. Not fast-forwarded (that would be a branch change) |
| Local vs origin | local `main` does NOT match `origin/main`; the checked-out branch matches its own origin branch |
| Stashes / extra worktrees | none |
| App code at `260ccb1` vs `626c30d` | **identical** for `apps/`, `services/api/routewise_api/`, `migrations/` (`git diff --quiet`). They differ only in `test_reroute.py`, `CLAUDE.md`, `.gitignore` and Phase 4 evidence text. So the app I ran is main's app |
| Open PRs | #11 (5A-1, draft, CONFLICTING), and dependabot #3, #7, #22, #23, #24, #25. None touched |

`git fetch --prune` ran (it updates remote-tracking refs and added four dependabot refs). It changes no branch.

## 2. How the app was run

- Local PostgreSQL started with the repo's `scripts/dev-db.sh start` (it was stopped; I stopped it again afterwards). New isolated database **`routewise_audit`** (dev, phone and e2e databases not touched). It still exists in `.local/` (git-ignored); drop it if you do not want it.
- API: `uvicorn` on `127.0.0.1:8030`. Web: Vite **dev server** on `localhost:5199` proxied to it (so `apps/web/dist` was not rebuilt).
- **Planning used the real local Valhalla tiles**, not recorded matrices: 13 orders, 3 riders, solved in 0.7 s.
- Browser: Playwright 1.63 headless Chromium. Chrome is not installed, so I ran `npx playwright install chromium` (the step DEVELOPMENT.md already prescribes) into `~/Library/Caches/ms-playwright`, outside the repo.
- Capture scripts: `capture-scripts/` (they read credentials from a file outside the repo; none are in them).

Journey data: Office/Warehouse set through the UI; a 13-row workbook with 2 error rows and 2 warning rows, re-uploaded corrected; two pins fixed through the UI; one same-pin pair grouped as one stop; 3 riders (Asha scooter, Bilal bike, Chitra scooter); Asha's setup done through the rider UI, Bilal's and Chitra's through the same rider API.

## 3. Screenshots

Folder: `docs/phase5/step1-audit/screenshots/` with `admin/` and `rider/`. Names are `<viewport>-<NN>-<screen>.png` (desktop 1280×800, mobile 390×844 at 2×). Mobile full-page shots of the rider route list are 11,000+ px tall; `rider/mobile-11`, `-14`, `-15`, `-16` are above-the-fold (viewport only) shots for readability.

**Gaps, stated plainly.** Admin mobile is missing counterparts of desktop `10` (import, warnings only), `14`, `15`, `16`, `22` (plan ready to optimize) and `23` (run in progress), because those states were consumed by the state-changing desktop pass. Mobile `17` was recaptured in the grouped state (not the suggestion state). Admin "live monitoring" and "round close" have no dedicated screen to capture (see §4.9, §4.10); the nearest screens are `25–29`. Rider screens are mobile only, as requested.

## 4. Screen-by-screen findings

Verdicts: **Redesign** / **Lightly align** / **Preserve**. Rider delivery flow is preserved as instructed (the brief and CLAUDE.md both say so).

### Admin

**4.1 Sign-in** (`admin/*-01`, `-02`). Purpose: sign in. Action: Sign in. Clear; the wrong-password message is generic (good). Friction: no show-password. Missing: no "who to ask / how to reset" (a reset needs the CLI), no locked-out or session-expired state shown. **Lightly align.**

**4.2 Orders, empty** (`-03`). Purpose: start state. Action: link to Import. Fine. Missing: no hint that Office/Warehouse and riders are needed too. **Lightly align** (an admin checklist belongs on this screen).

**4.3 Office & riders** (`-06`, `-07`). Purpose: depots plus rider profiles. Actions: Save Office/Warehouse; edit rider name/default vehicle. Friction: coordinates are typed as "lat, lng" text; the only check is an external "Check in Google Maps" link (no map). **Rider accounts cannot be created, deactivated or reset here; the page tells the admin to use the command-line tool.** Missing: rider account status, last sign-in, count of Pending orders a rider holds, any confirmation before deactivation (deactivation is CLI-only and silently marks plans out of date). **Redesign** (this is where rider-account controls and warnings belong).

**4.4 Import** (`-08`, `-09`, `-10`; mobile `-09-import-preview-errors`). Purpose: upload .xlsx, preview, save. Action: Upload and preview, then Save N orders. Friction: **one error row disables Save for the whole file** ("Fix the errors in the spreadsheet and upload it again"), so a 400-row file with one bad phone number is a full re-upload. The preview lists only problem rows; valid rows are never shown. Counters are inconsistent ("Orders 13" includes the 2 error rows that will not be saved; "Need a pin 1" next to "Rows with warnings 2"). The round gets an automatic name ("Import 21 Dec 2026 15:39 IST — audit-orders-fixed.xlsx"), which riders also see; it cannot be renamed. Missing: round name/date field, "download the problem rows". **Redesign.**

**4.5 Order review and fixes** (`-11` to `-15`; mobile `-11` to `-13`). Purpose: review orders, fix pins, edit details. Actions: filter "Only orders needing a pin", Edit, Save pin, Save details, Save planning. Works, and the guard text ("Needs a pin… Planning stays blocked") is good. Friction: the one banner mixes two different blockers ("2 of 13 orders need a valid pin… Rider setup: 1 item(s) to finish") with no detail on the second; the order editor is one long panel that mixes customer fields, location and planning (owner lock, priority); on mobile the open editor is roughly 1,200 px tall inside the card; Bulk assignment and Same-building stops are collapsed `<details>` that are easy to miss; **the Orders page has no refresh button and no polling** (it loads once, I verified in code), so it goes stale while riders work. **Redesign.**

**4.6 Same-building stops** (`-16`, `-17`). Purpose: group orders with an identical pin. Clear, explicit confirmation, honest about limits. **Lightly align** (surface the suggestion count outside the collapsed panel).

**4.7 Round setup / rider readiness** (`-18`, `-19`, `-21`; mobile same). Purpose: add riders to a round, see who has confirmed. Actions: Add rider, Save, Remove. Good: shows destination *type* only, never Home/Custom coordinates; clear "Not confirmed" badges. Friction: each unconfirmed rider shows two near-identical bullets ("has not chosen a destination" and "has not confirmed"); the admin cannot nudge a rider or see when they last signed in; "Remove" shows no warning about the Pending orders or plan it affects (I did not test the effect). The page is named "Round setup" but the round itself (name, date) cannot be set here. **Redesign.**

**4.8 Plan: readiness, mode, optimize** (`-20`, `-22`, `-23`). Purpose: pick a mode and run the optimizer. Good: the Optimize button says why it is disabled ("finish the readiness checklist") and limits are stated. Friction: the readiness list repeats the rider bullets from 4.7. The checklist and the Optimize button sit apart from the result. **Lightly align.**

**4.9 Route review and route issue** (`-24`, `-27`; mobile same). Purpose: review the saved plan per rider; see why it is stale. Good: "Plan out of date. Orders, riders, destinations or the Office/Warehouse changed after this plan was made" and the Out-of-date tag in history; totals are labelled "planned, not distance left". Friction: routes are text lists only, no map; the banner does not say what changed or which order caused it; Bilal's card says he has no Pending orders but not why the optimizer gave him none; after a rider recalculates, Asha's card shows **two lists** (her recalculated route, then the original plan) with only a small caption separating them. **Redesign** (a map and a per-rider summary are the obvious gap; keep the version history).

**4.10 Live monitoring.** **There is no monitoring screen.** The only places an admin sees rider progress are status pills in the Orders table (`-25`, `-28`) and the "Deliveries updated" tag on a plan version. There are no per-rider counts (Pending/Postponed/Completed), no "updated at" time on Orders, and no auto-refresh. The Plan page re-reads on window focus and has a manual "Refresh readiness". "Review delivery status centrally" is an approved requirement (Product, line 20). **New screen needed.**

**4.11 Round close.** **No close, archive or end-of-round summary exists.** With all 13 orders Completed (`-28`, `-29`) the Orders page looks exactly as before, with no completion signal. A round close is **not** in the approved R01–R24 baseline (I grepped Product), so it needs an owner decision before it is built (see "Later", and note the 30-day customer-detail retention in D10 will need some notion of a finished round).

**Mobile admin shell** (all admin mobile shots). The header wraps to three rows and is **204 px of an 844 px screen (24%)** on every admin page. No page overflowed horizontally at 390 px. A few controls are under 40 px high on Orders (2), Round setup (1), Plan (3) and Office & riders (2); I did not itemize them. Accessibility was not audited with a tool (no axe run).

### Rider (mobile, 390 px)

**4.12 Sign-in** (`rider/-01`). As 4.1. **Preserve.**

**4.13 Setup and destination confirmation** (`-02` to `-04`). Purpose: the rider chooses where the route ends and confirms. Five labelled options with hints, Save then Confirm, a disabled Confirm that explains why, and Home/Custom marked "only you can see this". Clear. Friction: none material. Missing: nothing found. **Preserve.**

**4.14 Route list and delivery actions** (`-05`, `-06`, `-11`). Purpose: deliver in order. Actions: Call, Navigate, Mark delivered (two-step "Yes, delivered"), Postpone. Works and is tested. Friction: above the first stop card there are about **1,812 CSS px** of content (round picker, the setup card, the next-customer panel, the "Recalculate my route" card and the Route card), i.e. more than two screens of scrolling; the next customer then appears twice (the panel and stop 1) with two Call buttons. Shared stops are clear ("2 customers at this location", one Navigate). **Preserve**; if anything, a light alignment that collapses the already-confirmed setup card needs the owner's say-so (CLAUDE.md fixes the Route card design).

**4.15 Postponement** (`-07`, `-09`). "Customer unavailable" postpones in one tap; Postponed orders sit in their own section with "Return to Pending". Clear. **Preserve.**

**4.16 Reroute** (`-10`, `-12`, `-13`). Origins are buttons, none preselected, each says what it is and is not ("Not your current position"). Result text is honest ("from your last completed stop, not your current position"). I could only exercise "last completed stop"; GPS was not tested. **Preserve.**

**4.17 Behaviour when the connection fails, on current main** (`-14`, `-15`, `-16`). Loaded page, then the network cut: "Refresh" shows "Could not load your rounds." in red while the old content stays on screen with **no "as of" time**. A Postpone attempt gives an honest message ("The change may or may not have reached the server… Retry: mark Postponed"). A reload fails with the browser's own offline page (`ERR_INTERNET_DISCONNECTED`): there is no service worker, manifest, snapshot or queue on main. At cold start, any failure of the session check on main shows the **login form** (App.tsx catches everything as "no session"), which looks like a sign-out. **Redesign** (this is Step 3).

## 5. Phase 5A-1 (branch `feature/phase5a1-offline-shell`, PR #11)

### Commits (merge-base with main `4609df5`)

| Commit | What | Verdict |
|---|---|---|
| `122e913` | Phase 5 implementation plan (docs only). Also lives alone on `docs/phase5-implementation-plan`, which has no PR | keep as docs; needs updating for Steps 2–5 |
| `a11a993` | **5A-1 itself**: 41 files, +1,794 / −68 | the part worth keeping |
| `e1cedc4` | cherry-pick of main's `3a25e46` (reroute test race) | **duplicate; drop** |
| `cb7e60c` | CLAUDE.md note for that fix | **superseded by main's `9c7de50`; drop** (this is the conflict) |

PR #11 shows 60 files / +19,542 because it also carries the plan and ~17,000 lines of Phase 4 investigation evidence that are already on main.

### What 5A-1 changes (a11a993)

- Service worker generated at build time from the files the build wrote: `vite-plugin-shell.ts`, `src/sw/generate.ts`, `src/sw/worker.template.js`. Precaches only `index.html`, content-hashed JS/CSS, manifest, icons. Never touches `/api/`, non-GET, cross-origin or unlisted files. Install fails (and deletes its cache) if any file is missing or the wrong type. No `skipWaiting`; updates wait.
- `src/offline/shell.ts` (registration, only for a built app in a secure context), `UpdateBanner.tsx` ("Reload to update"), `ConnectPage.tsx` ("Connect to load your deliveries… You have not been signed out").
- `api.ts` / `App.tsx`: `loadSession` returns null **only** on a real 401; a network failure or timeout shows the connect screen, not the login form.
- `main.py`: `no-cache` revalidation for the shell, correct MIME types for `sw.js` and the manifest, immutable cache for `/assets/*` only; API stays `no-store`; security headers unchanged.
- Manifest + two placeholder icons; `index.html` links; 8 Playwright specs, 40+15+8+6 vitest tests, 16 backend header tests.

### What offline behaviour exists

| | main | 5A-1 branch |
|---|---|---|
| App loads with no connection (after one online visit) | no | **yes**, via the worker (Chromium, a stopped server, per its report) |
| Startup with unreachable server | login form (looks signed out) | connect screen, cookie kept, auto-retry on `online` |
| Rider deliveries available offline | no | **no** ("not saved on this device") |
| Queued status changes / sync | no | **no** |
| Honest failure message on a failed save | yes | unchanged |
| Reroute offline | disabled | unchanged |

So 5A-1 is only the shell. It does not deliver R21 (own list offline, queued changes, sync); that is Step 3.

### Conflicts

`git merge-tree` against `origin/main`: **one conflict, `CLAUDE.md`** (both sides rewrote the same "test race" sentence). No code conflicts. The branch lacks main's `opentelemetry-api` 1.45.2 and `react-router` 8.5.3 bumps, but its `package.json` is untouched, so they merge cleanly.

### Failed checks and cause

PR #11's CI: 6 of 7 checks passed (Web, Routing regression, three CodeQL jobs, CodeQL). **One failed: "API (pytest on PostgreSQL…)"**. Cause, from the log: pytest itself **passed (481 passed, 3 skipped)**; the failing step is `pip-audit`, which reported `opentelemetry-api 1.45.1` → **CVE-2026-126360, fix 1.45.2**. That advisory was published after the run. It is a dependency issue, not a defect in 5A-1, and main already carries the fix (PR #17).

### Verified by me (scratch copy, repo untouched)

I built `git merge-tree origin/main origin/feature/phase5a1-offline-shell` (tree `f554cf9`, CLAUDE.md conflict markers left in place) in the scratchpad with main's `node_modules`:

| Check | Result |
|---|---|
| `npm run typecheck` | clean |
| `vitest run` | **153 passed** |
| `vite build` | succeeds; "shell worker 066cca4480eb: 6 public files precached" |
| `pytest tests/test_shell_headers.py` | **16 passed** |

**Not re-run by me:** the 8 offline-shell Playwright specs, the full backend suite, the full browser suite. Their results are the branch's own report (142 passed / 4 skipped; 9 passed on the FastAPI config), unverified here.

### Reusable parts

Everything in `a11a993` is reusable for the pilot: the worker, generator, plugin and headers are independent of the admin redesign (they touch `App.tsx`, `api.ts`, `main.tsx`, `index.html`, `main.py`, not the pages). `ConnectPage` is throwaway: Step 3's snapshot replaces it for riders. Review points before merging: (1) the connect screen says "Connect to load your **deliveries**" for admins too; (2) any non-401 failure, including a 5xx, shows it; (3) `UpdateBanner` is fixed to the bottom and may overlap the rider's action buttons (not checked visually); (4) cache-first means the first load after a deploy shows the previous build, which matters when Step 2 changes the UI often; (5) a worker only registers in a secure context, so the Wi-Fi HTTP test address never exercises it (needs Step 4's HTTPS).

### Recommendation: **cherry-pick selected commits onto a new branch from `origin/main`.**

1. New branch from `origin/main` (`626c30d`).
2. Cherry-pick `a11a993` only; resolve the `CLAUDE.md` hunk by hand (keep main's wording and the 5A-1 line).
3. Do **not** bring `e1cedc4` or `cb7e60c` (duplicates of main's fix). Bring `122e913` (the plan) only after it is updated for the new five-step plan.
4. Re-run typecheck, vitest, build, header tests and the FastAPI offline-shell spec, and confirm CI is green including `pip-audit`.

Why not a plain rebase: `cb7e60c` would conflict again and PR #11 carries 17,000 lines of duplicate evidence; a rebase needs the same manual work and keeps the noise. Why not rebuild: the code is small, reviewed, tested, and independent of the redesign. Rebuilding would cost more and re-create the same fixes. **Not performed.**

## 6. Fix list

### Must fix before pilot

| # | Item | Acceptance criteria |
|---|---|---|
| M1 | **Rider offline snapshot, queued status changes and sync (R21, D09)**. Today a reload with no signal shows the browser's offline page | (a) After one online sync, with airplane mode on and the app closed and reopened, the rider sees their own list and stop order. (b) The snapshot holds only that rider's data, expires 18 h after the last sync and shows its age. (c) Postpone/Complete offline show "waiting to send"; on reconnect each is sent exactly once (replaying a request returns the original answer). (d) A stale change never undoes a Completed order. (e) Logout with unsent changes warns first. (f) Tested on a real phone, airplane mode, no lost or duplicate updates |
| M2 | **Offline app shell on current main** (5A-1 via cherry-pick) | Branch from `origin/main` passes typecheck, vitest, build, backend header tests and the FastAPI offline-shell spec; CI fully green including `pip-audit`; CLAUDE.md conflict resolved; no API response or customer data in Cache Storage (the existing spec 5 passes) |
| M3 | **Honest stale/offline state in every rider and admin data view** | Any failed load shows "Last updated hh:mm" and an offline indicator; stale data is never presented as current; a failed session check never shows the login form |
| M4 | **Admin sees rider progress without reloading** (approved: "review delivery status centrally") | Per-rider Pending/Postponed/Completed counts and "updated at"; refreshes on a visible button and at most every N seconds while the tab is visible; stops when hidden; no stored positions; works at 390 px |
| M5 | **Rider-account controls and warnings** | Admin can create a rider (one-time password shown once), reset a password and deactivate, from the UI. Deactivate/reset end that rider's sessions. Before deactivating or removing from a round, the screen shows how many Pending orders they hold and requires confirmation. `require_admin` + CSRF, tests, no customer fields logged |
| M6 | **Import no longer blocks a whole file on one bad row** (or offers an in-app fix) | Admin can import the valid rows and download/see the rows that failed with the reason, or correct them in the preview; counts add up (saved + skipped = rows) |
| M7 | **A usable round name** | Admin can name the round at import or afterwards; riders and admins see that name, not the filename |
| M8 | **HTTPS and real-device test of the shell and offline path (Step 4)** | The built app on HTTPS (or `localhost` over USB) installs the worker and passes M1 on the owner's phone; results recorded as owner-reported |
| M9 | **No regression of the rider flow** | The existing rider Playwright specs (3A/3B/4A/4B/4D) and vitest pass unchanged after Steps 2 and 3; any rider screen change has the owner's approval |

### Should fix if time permits

- S1 Admin mobile header: collapse to a menu so it is not 24% of the screen; fix the ~8 controls under 40 px.
- S2 Merge the two blocker bullets per rider on Round setup and Plan; say which rider setup item blocks the Orders banner.
- S3 Plan page: a map or per-rider summary strip; explain a rider with no orders; show a recalculated rider route and the original plan as clearly separate states; name the change that made a plan out of date.
- S4 Order editor: split the pin fix from planning; keep the pin fix first on mobile.
- S5 Surface bulk assignment and same-building suggestions outside collapsed panels.
- S6 Run an automated accessibility check (axe) over admin and rider pages.
- S7 Run the Playwright suites in CI (CI currently runs only vitest, backend tests and the build).
- S8 Rider screen: collapse the confirmed setup card (needs owner approval; Route card design stays as is).
- S9 `UpdateBanner` must not cover the bottom action buttons; the connect screen must not say "deliveries" to an admin.

### Later

- L1 Round close/archive and an end-of-round summary: **not in R01–R24**; owner decision needed, and tie it to the 30-day retention (D10).
- L2 Map pin picker for Office/Warehouse; notifications or reminders to riders; production hosting and backup/restore (Step 5); real-GPS pilot measures; custom icons; offline reroute (explicitly out of scope, R22).

## 7. What I could not run or verify

- **Not run:** the full backend suite, the full Playwright suites, the offline-shell specs, `phone-server.sh`/phone database (deliberately untouched). Not checked on a real phone or in any browser but Chromium. No real GPS; reroute was tested with the "last completed stop" origin only.
- **Not tested:** effect of "Remove rider from round" on assigned orders, login rate limiting, session expiry screens, `UpdateBanner` overlap, accessibility with a tool, screens at widths other than 1280 and 390.
- **Screens that do not exist** (monitoring dashboard, round close) are reported as absent, not screenshotted.
- A few mobile admin shots are missing (§3).
- Local `main` is still 7 commits behind origin; I did not move it.
- The Vite dev server was used instead of the built app, so service-worker behaviour was **not** seen live; the offline-shell facts come from the branch's report, the merged-tree test runs above and code reading.
- Playwright's Chromium (94 MiB) was downloaded into the user cache, and the audit DB `routewise_audit` remains in `.local/`.
