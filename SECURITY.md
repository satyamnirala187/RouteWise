# Security policy

RouteWise is deployed for **testing with synthetic data only**. It is not in real production
use and not production-ready. This repository holds source code, synthetic test data and test
evidence only; it contains no real customer data and no credentials.

## Reporting a vulnerability

Please report suspected vulnerabilities **privately** through GitHub's private vulnerability
reporting: open the repository's **Security** tab and choose **Report a vulnerability**. Do not
open a public issue, pull request or discussion for a security problem.

Please include what is affected (file, endpoint or commit), how to reproduce it and the impact
you expect. Do not access data that is not yours, and do not test against any system you do not
own. That includes the RouteWise test deployment: please test a local copy instead
([how to run it](docs/DEVELOPMENT.md)).

This is a small owner-run project. Reports are read on a best-effort basis; there is no bug
bounty.

## Supported versions

Only the latest commit on `main` is maintained.

## Scope notes

- Secrets belong only in the git-ignored `.env` (see `.env.example`); none are committed.
- Tests use synthetic customers and public OpenStreetMap points. Planning tests replay
  recorded road matrices; no live map tiles or paid map services are used in CI.
- Reviews: [before publication](docs/SECURITY-REVIEW.md) (October 2026) and the newer
  [recheck before hosting](docs/phase5/security/REPORT.md) (December 2026).
