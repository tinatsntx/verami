# Release-Grade Signoff

Phase 2.6 makes live signoff attestation-first. A release is not `go` because CI is green. It is `go` only when named humans attest the live checks, protected worker and cron health are captured, required drills are recorded, and the result is persisted to both admin audit and a readable repo artifact.

## Official commands

Run these from the repo root:

```bash
npm run release:preflight:live
npm run release:signoff:live
```

`npm run release:signoff:live` always runs preflight first. If any required input is missing, it exits before lint, test, smoke, or live suites.

## Required environment

The live signoff lane requires all of the following:

- `VERAMI_API_URL`
- `VERAMI_WEB_URL`
- `RELEASE_SIGNOFF_ADMIN_TOKEN`
- `RELEASE_SIGNOFF_ENV_LABEL`
- `RELEASE_SIGNOFF_ENV_TAG`
- `RELEASE_SIGNOFF_EXPECTED_LAUNCH_MODE`
- `RELEASE_SIGNOFF_ATTESTATION_FILE`
- `RELEASE_SIGNOFF_DRILL_EVIDENCE_FILE`
- `RELEASE_SIGNOFF_CONFIRM_LIVE=live_signoff_acknowledged`
- `RELEASE_SIGNOFF_CONFIRM_NON_PRODUCTION_DATABASE=non_production_database_confirmed`
- `DATABASE_URL`

Preflight checks:

- `/health/meta` on the API
- `/health` on the web app
- `/api/admin/pilot/health` with the supplied admin token
- the attestation JSON structure
- the drill evidence JSON structure

If `DATABASE_URL` does not look obviously non-production, preflight emits a warning and still requires the explicit non-production confirmation string.

## Required artifacts

The operator must supply two JSON files before live signoff:

- attestation file
  Path example: [docs/production/release-signoff-attestation.example.json](/Users/mstin/code/duet-concierge/docs/production/release-signoff-attestation.example.json)
- drill evidence file
  Path example: [docs/production/drill-evidence.example.json](/Users/mstin/code/duet-concierge/docs/production/drill-evidence.example.json)

The attestation file must include named humans, start and end timestamps, expected launch mode, URL confirmation, launch mode confirmation, and pass or fail status for every manual check.

The drill file must include one record for each required drill:

- verification vendor outage
- report spike
- waitlist-only mode
- worker / cron stopped
- mistaken invite flood
- purge backlog

## Required manual checks

Every live signoff must attest these checks individually:

- member login + launch gate
- invite and waitlist path
- verification status surface
- privacy export surface
- privacy deletion surface
- report submission to moderation case creation
- admin ops visibility
- worker and cron health visibility
- launch mode visibility and audit trail

The signoff script marks the release `no_go` if any of these are not `passed`.

## Required command lane

The official signoff lane runs:

```bash
npm run lint
npm run typecheck
npm run test
npm run build
npm run test:e2e
npm run release:live:required
npm run release:smoke:live
npm run release:smoke:live-ui
```

`npm run release:live:required` is the hard gate for mandatory Playwright live coverage. Required live specs are not allowed to silently skip in the official signoff lane.

## Persistence and outputs

When signoff runs successfully enough to reach persistence, it writes to:

- admin audit
  `release.signoff.record`
- admin audit
  `release.drill.record`
- repo artifact
  `docs/release-signoff/YYYY-MM-DD-phase-2-6.md`

The repo artifact includes:

- preflight summary
- attestation summary
- command results
- manual check results
- protected worker and cron health
- drill evidence summary
- final recommendation

## Recommendation rules

The script recommends:

- `pilot_go` only when blockers are empty and warnings are empty
- `pilot_go_with_restrictions` when blockers are empty and warnings remain
- `no_go` when any blocker exists

Common blockers:

- missing or failed required command
- missing manual attestation
- incorrect URL or launch mode confirmation
- protected worker or cron status is red
- protected readiness snapshot is red
- missing required drill evidence
- failed drill
- admin audit persistence failure

## Cohort activation rule

First cohort activation is blocked unless the latest persisted signoff is a real `pilot_go` and the required drills are completed. Admin cohort controls and invite campaign creation both enforce this gate.

## Operator flow

1. Prepare the attestation and drill evidence JSON files.
2. Export the required environment values.
3. Run `npm run release:preflight:live`.
4. Fix any preflight failure before continuing.
5. Run `npm run release:signoff:live`.
6. Open `/admin/ops` and confirm the latest signoff, drill summary, cohort gate, and watch mode status.
7. Only after a real `pilot_go`, activate the first small invite cohort.
