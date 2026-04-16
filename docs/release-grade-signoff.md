# Release-Grade Signoff

Phase 2.7 makes live signoff evidence-bundle-first. A release is not `go` because CI is green. It is `go` only when named humans capture attestation in the admin surface, protected worker and cron health are freshly captured, required drills are recorded with timestamps, and the result is persisted to admin audit plus both Markdown and JSON repo artifacts.

## Official commands

Run these from the repo root:

```bash
npm run release:preflight:live
npm run release:go-no-go
npm run release:activate:first-cohort
npm run release:watch:first-cohort
```

`npm run release:go-no-go` always runs preflight first. If any required input is missing, it exits before lint, test, smoke, or live suites.

## Required environment

The live signoff lane requires all of the following:

- `VERAMI_API_URL`
- `VERAMI_WEB_URL`
- `RELEASE_SIGNOFF_ADMIN_TOKEN`
- `RELEASE_SIGNOFF_ENV_LABEL`
- `RELEASE_SIGNOFF_ENV_TAG`
- `RELEASE_SIGNOFF_EXPECTED_LAUNCH_MODE`
- `RELEASE_SIGNOFF_CONFIRM_LIVE=live_signoff_acknowledged`
- `RELEASE_SIGNOFF_CONFIRM_NON_PRODUCTION_DATABASE=non_production_database_confirmed`
- `DATABASE_URL`

Optional file fallback only:

- `RELEASE_SIGNOFF_ATTESTATION_FILE`
- `RELEASE_SIGNOFF_DRILL_EVIDENCE_FILE`

Preflight checks:

- `/health/meta` on the API
- `/health` on the web app
- `/api/admin/pilot/health` with the supplied admin token
- supported Node.js and npm versions
- either the latest backend-captured attestation or the attestation JSON fallback
- either the latest backend-captured drill set or the drill JSON fallback

If `DATABASE_URL` does not look obviously non-production, preflight emits a warning and still requires the explicit non-production confirmation string.

## Operator-first evidence capture

Preferred path:

1. Open `/admin/ops`.
2. Capture the named operator / approver attestation.
3. Record required drill evidence one drill at a time.
4. Capture protected live health immediately before signoff.
5. Export the evidence bundle JSON if needed.

JSON file fallback is still supported for recovery workflows, but Phase 2.7 treats file-sourced attestation or drill evidence as a blocker for a real `pilot_go`.

Fallback file examples:

- [release-signoff-attestation.example.json](/Users/mstin/code/duet-concierge/docs/production/release-signoff-attestation.example.json)
- [drill-evidence.example.json](/Users/mstin/code/duet-concierge/docs/production/drill-evidence.example.json)

The attestation capture must include named humans, roles, start and end timestamps, expected launch mode, URL confirmation, launch mode confirmation, go / no-go acknowledgement, and pass or fail status for every manual check.

The drill set must include one record for each required drill:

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
- admin audit
  `release.attestation.capture`
- admin audit
  `release.health.capture`
- admin audit
  `release.cohort.activation` / `release.cohort.freeze`
- repo artifact
  `docs/release-signoff/YYYY-MM-DD-phase-2-7.md`
- repo artifact
  `docs/release-signoff/YYYY-MM-DD-phase-2-7.json`

The repo artifact includes:

- preflight summary
- attestation summary
- toolchain summary
- command results
- manual check results
- protected worker and cron health
- drill evidence summary
- evidence-source metadata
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
- missing go / no-go acknowledgement
- protected worker or cron status is red
- protected readiness snapshot is red
- protected live health capture is stale or missing
- missing required drill evidence
- stale drill evidence
- failed drill
- file-based evidence in the Phase 2.7 live lane
- admin audit persistence failure

## Cohort activation rule

First cohort activation is blocked unless the latest persisted signoff is a real `pilot_go`, the attestation is backend-captured, the protected live health capture is fresh, and the required drills are completed inside the recency window. Generic launch-control escalation is rejected; activation must go through the explicit `/api/admin/pilot/:regionKey/activate-first-cohort` workflow and confirmation text.

## Operator flow

1. Capture attestation, drill evidence, and protected health in `/admin/ops`.
2. Export the required environment values.
3. Run `npm run release:preflight:live`.
4. Fix any preflight failure before continuing.
5. Run `npm run release:go-no-go`.
6. Open `/admin/ops` and confirm the latest evidence bundle, signoff, drill summary, cohort gate, and watch mode status.
7. Only after a real `pilot_go`, run `npm run release:activate:first-cohort`.
8. Use `npm run release:watch:first-cohort` during Day 0 / 24h / 72h reviews.
