# Release-Grade Signoff

Phase 2.8 makes repo-proof and live evidence both mandatory. A release is not `go` because targeted tests passed. It is `go` only when the supported toolchain, full-monorepo repo-proof, named human attestation, protected live health, and fresh drill evidence all exist on the same release commit.

## Official commands

Run these from the repo root:

```bash
npm run release:repo-proof
npm run release:preflight:live
npm run release:go-no-go
npm run release:activate:first-cohort
npm run release:watch:first-cohort
```

`npm run release:go-no-go` always runs repo-proof first and then preflight. If repo-proof, toolchain, worktree, or live evidence requirements are missing, it writes a `NO_GO/FREEZE` artifact and exits non-zero.

## Mandatory repo-proof

`npm run release:repo-proof` is the only valid repo-wide proof for the release commit. It must cover:

```bash
npm run lint
npm run typecheck
npm run test
npm run build
```

Phase 2.8 rules:

- Node major must be `20.x`
- npm major must be `10.x`
- the worktree must be clean except for approved release evidence outputs in `docs/release-signoff/`
- the repo-proof artifact must match the current `git rev-parse HEAD`

Repo-proof writes `docs/release-signoff/YYYY-MM-DD-phase-2-8-repo-proof.json`.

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

Preflight fails closed if any of these are missing:

- supported Node.js and npm major versions
- repo-proof pass on the current commit SHA
- clean worktree outside approved evidence outputs
- API `/health/meta`
- web `/health`
- protected `/api/admin/pilot/health`
- named human attestation
- fresh required drill evidence

## Operator-first evidence capture

Preferred path:

1. Open `/admin/ops`.
2. Capture the named operator / approver attestation.
3. Record the required drills one drill at a time.
4. Capture protected live health immediately before signoff.
5. Export the evidence bundle JSON if needed.

JSON file fallback is still supported for recovery workflows, but a real `pilot_go` requires backend-captured attestation and drill evidence.

## Required drills

Phase 2.8 requires fresh completed evidence for:

- verification vendor outage
- report spike
- waitlist-only mode
- worker / cron stopped

Optional only when relevant to the actual environment:

- mistaken invite flood
- purge backlog

Each required drill should record who ran it, when it started and ended, expected behavior, observed behavior, outcome, and linked evidence.

## Required live command lane

After repo-proof and preflight pass, the official live lane runs:

```bash
npm run test:e2e
npm run release:live:required
npm run release:smoke:live
npm run release:smoke:live-ui
```

Required live suites are not allowed to skip silently. Any required-suite skip or failure produces `NO_GO/FREEZE`.

## Persistence and outputs

When signoff runs, it writes:

- repo artifact
  `docs/release-signoff/YYYY-MM-DD-phase-2-8-repo-proof.json`
- repo artifact
  `docs/release-signoff/YYYY-MM-DD-phase-2-8.md`
- repo artifact
  `docs/release-signoff/YYYY-MM-DD-phase-2-8.json`
- admin audit
  `release.attestation.capture`
- admin audit
  `release.drill.record`
- admin audit
  `release.health.capture`
- admin audit
  `release.signoff.record`
- admin audit
  `release.cohort.activation` / `release.cohort.freeze`

The Phase 2.8 artifact records:

- repo-proof status
- preflight status
- live command results
- persistence status
- blocker ledger with owner, severity, evidence, and next action
- cohort activation state
- required 72-hour watch checkpoints

## Recommendation rules

The lane returns:

- `pilot_go` only when blockers are empty and warnings are empty
- `pilot_go_with_restrictions` only when blockers are empty and warnings remain
- `no_go` for any missing repo-proof, missing live evidence, failing command, stale drill, red protected health, or persistence failure

If the result is not a real `pilot_go`, the launch state is `NO_GO/FREEZE` and first-cohort activation stays blocked.
