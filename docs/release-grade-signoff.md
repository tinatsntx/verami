# Release-Grade Signoff

Phase 2.9 makes the managed runner the canonical release path. A release is not `go` because a laptop script passed. It is `go` only when the protected workflow, pinned toolchain, full repo-proof, named human attestation, protected live health, and fresh drill evidence all exist on the same commit and environment.

## Canonical execution path

Use `.github/workflows/release-go-no-go.yml` with the protected `pilot-live-signoff` environment. The canonical order is:

1. `npm run bootstrap`
2. `npm run release:doctor`
3. `npm run release:repo-proof`
4. `npm run release:preflight:live`
5. `npm run release:go-no-go`
6. `npm run release:activate:first-cohort` only when the signoff recommendation is a real `pilot_go`
7. `npm run release:watch:first-cohort` for checkpoint review

Local execution is still useful for debugging, but it is not the authoritative launch path.

## Official commands

```bash
npm run release:doctor
npm run release:repo-proof
npm run release:preflight:live
npm run release:go-no-go
npm run release:activate:first-cohort
npm run release:watch:first-cohort
```

`npm run release:go-no-go` shells into `scripts/release/signoff.cjs`, which consumes doctor, repo-proof, preflight, live-suite, protected health, and persistence results from the same run.

## Mandatory repo-proof

`npm run release:repo-proof` is the only valid repo-wide proof for the release commit. It must cover:

```bash
npm run lint
npm run typecheck
npm run test
npm run build
```

Phase 2.9 rules:

- Node must be `20.19.x`
- npm must be `10.x`
- the worktree must be clean except for approved release evidence outputs
- the repo-proof artifact must match the current `git rev-parse HEAD`
- the go/no-go lane must consume the repo-proof artifact from the same run

Repo-proof writes `docs/release-signoff/YYYY-MM-DD-phase-2-9-repo-proof.json` by default, or the managed-runner override path under `.release-artifacts/`.

## Required environment contract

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

Optional file-backed evidence inputs:

- `RELEASE_SIGNOFF_ATTESTATION_FILE`
- `RELEASE_SIGNOFF_DRILL_EVIDENCE_FILE`

See [env-contract.md](/Users/mstin/code/duet-concierge/docs/release-signoff/env-contract.md) and [env-contract.example.json](/Users/mstin/code/duet-concierge/docs/release-signoff/env-contract.example.json) for the exact contract used by `npm run release:doctor`.

## Operator-first evidence capture

Preferred path:

1. Open `/admin/ops`.
2. Capture the named operator and approver attestation.
3. Record the required drills.
4. Capture protected live health immediately before signoff.
5. Export the evidence bundle only when recovery or workflow file input is needed.

File-backed attestation and drill evidence are allowed for recovery, but a real `pilot_go` still requires protected admin persistence and matching commit/environment evidence.

## Required drills

Phase 2.9 requires fresh completed evidence for:

- verification vendor outage
- report spike
- waitlist-only mode
- worker / cron stopped

Optional only when relevant:

- mistaken invite flood
- purge backlog

Each drill must be tied to the same environment tag and release commit used by signoff.

## Required live command lane

After doctor, repo-proof, and preflight pass, the official live lane runs:

```bash
npm run test:e2e
npm run release:live:required
npm run release:smoke:live
npm run release:smoke:live-ui
```

The live API smoke is read-only for member data: it checks representative Texas
ZIPs (Austin 78701, Houston 77002, El Paso 79901, Brownsville 78520,
Amarillo 79101, and Texarkana 75501) through the launch geo-check and requires
each to return `CONTINUE`. An Atlanta 30301 control must not be admitted.

Required live suites are not allowed to skip silently. Any required-suite skip or failure produces `NO_GO/FREEZE`.

## Persistence and artifacts

Every managed run must retain:

- doctor JSON
- admin-auth JSON
- repo-proof JSON
- preflight JSON
- protected health snapshot JSON
- attestation JSON used
- drill evidence JSON used
- final signoff JSON
- final signoff Markdown
- workflow summary / console output

The runner persists:

- `release.attestation.capture`
- `release.drill.record`
- `release.health.capture`
- `release.signoff.record`
- `release.cohort.activation`
- `release.cohort.freeze`

The Phase 2.9 signoff artifact records:

- repo-proof status
- doctor and preflight status
- live command results
- persistence status
- protected health used in the decision
- blocker ledger with owner, severity, evidence, and next action
- current activation posture and freeze reason
- required 72-hour watch checkpoints

## Recommendation rules

The lane returns:

- `pilot_go` only when blockers are empty and warnings are empty
- `pilot_go_with_restrictions` only when blockers are empty and warnings remain
- `no_go` for any missing repo-proof, missing live evidence, bad admin auth, failing command, stale drill, red protected health, or persistence failure

If the result is not a real `pilot_go`, the launch state is `NO_GO/FREEZE` and first-cohort activation stays blocked.
