# Pilot Go / No-Go / Freeze

Use this with `/admin/ops`, the latest persisted release evidence bundle, and the managed-runner artifact set from `.github/workflows/release-go-no-go.yml`.

## Real go criteria

Only use `pilot_go` when all are true:

- `npm run release:doctor` passed on the managed runner
- `npm run release:repo-proof` passed on the current release commit
- `npm run release:preflight:live` passed
- `npm run release:go-no-go` completed with recommendation `pilot_go`
- the persisted signoff has `schemaVersion=phase_2_10`
- the persisted signoff has `authoritativeOutcome=pilot_go`
- the persisted signoff has `releaseMetadata.source=managed_runner`
- the persisted signoff has `releaseMetadata.dryRun=false`
- named operator and approver attestation are present, backend-captured, and match the release commit and environment
- every manual live check is attested `passed`
- protected worker, cron, and readiness health are fresh and not red
- protected live health capture commit SHA matches the release commit
- required live suites, live smoke, and live UI smoke all passed
- required Phase 2.10 drills are completed and inside the recency window
- `/admin/ops` shows `launchPosture.status=pilot_go`, `launchPosture.authoritativeOutcome=pilot_go`, and `activationGate.allowed=true`

## Restricted go

Use `pilot_go_with_restrictions` only when the signoff recommendation says so and the cohort remains intentionally small. Default restrictions:

- `invite_only_small_cohort`
- explicit manual approval before any cohort expansion
- same-day freeze path already rehearsed
- named owners for each 72-hour watch checkpoint

## No-go / freeze triggers

Use `no_go/freeze` or freeze immediately when any of these are true:

- doctor, repo-proof, or preflight fails
- latest authoritative outcome is `awaiting_operator_dispatch`
- latest authoritative outcome is `no_go/freeze`
- latest signoff recommendation is not `pilot_go`
- latest attestation is missing, malformed, stale, or file-sourced
- latest protected live health capture is missing, stale, red, or on a different commit
- worker or cron health is red or unavailable
- required live suites did not run cleanly
- any manual attestation item is missing or failed
- any required drill is missing, failed, stale, or on the wrong commit/environment
- launch mode visibility or audit trail is ambiguous
- privacy export or deletion execution cannot be proven
- report submission does not reliably create moderation work
- admin audit persistence fails

## Operator-ready closure

Use `awaiting_operator_dispatch` only when all of these are true:

- the protected managed dry-run completed end-to-end
- the artifact bundle is complete and exportable
- the remaining blocker is human/operator dispatch, approval, or protected-environment access
- no fake live evidence was created

## First cohort activation guardrail

Do not activate the first invite cohort unless all are true:

- `/api/admin/pilot/health` shows `cohort.activationGate.allowed=true`
- `/api/admin/release/posture` shows `status=pilot_go`
- `/api/admin/release/posture` shows `authoritativeOutcome=pilot_go`
- the latest persisted signoff is no more than 4 hours old
- the signoff commit SHA, environment label, and expected launch mode match the activation target
- the latest persisted signoff is not a dry-run

Activation must go through the explicit first-cohort route and confirmation text. If `release:go-no-go` returns anything except a real `pilot_go`, stay blocked.

## 72-hour watch checkpoints

If the first cohort is activated, review and record at:

- T+1h
- T+6h
- T+24h
- T+48h
- T+72h

At each checkpoint, record:

- worker / cron health
- queue and backlog health
- launch gate pass / fail counts
- verification funnel health
- moderation case volume and SLA
- privacy export / deletion job health
- report submission health
- concierge and match core flow health
- active freeze status
- incidents opened since the prior checkpoint

## Containment actions

### Switch to waitlist-only

1. Open `/admin/ops`.
2. Use the explicit freeze control with target `waitlist_only`.
3. Verify `/admin/ops` shows the new effective mode, cohort event, and launch posture.

### Freeze new admissions

1. Open `/admin/ops`.
2. Use the explicit freeze control with target `pilot_paused`.
3. Confirm new admissions and invite redemption are closed.

### Manual-review-only trust fallback

1. Change the affected `TRUST_MODE_*` environment setting to `manual_review_only`.
2. Restart the affected service.
3. Verify `/admin/ops` reflects the degraded state truthfully.

### Revert deploy

1. Roll back backend, worker, cron, and web to the last known-good deploy.
2. Re-run doctor, repo-proof, preflight, and the live smoke commands.
3. Record the rollback in the next signoff artifact.
