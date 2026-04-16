# Pilot Go / No-Go / Freeze

Use this with `/admin/ops`, the latest persisted release evidence bundle, and the current watch snapshot.

## Real go criteria

Only use `pilot_go` when all are true:

- `npm run release:repo-proof` passed on the current release commit
- `npm run release:preflight:live` passed
- `npm run release:go-no-go` completed with recommendation `pilot_go`
- named operator and approver attestation are present and backend-captured
- every manual live check is attested `passed`
- protected worker and cron health are fresh and not red
- protected live health capture commit SHA matches the release commit
- required live suites, live smoke, and live UI smoke all passed
- required Phase 2.8 drills are completed and inside the recency window
- `/admin/ops` shows `activationGate.allowed=true`

## Restricted go

Use `pilot_go_with_restrictions` only when the signoff output says so and the cohort remains intentionally small. Default restrictions:

- `invite_only_small_cohort`
- explicit manual approval before any cohort expansion
- same-day freeze path already rehearsed
- named owners for each 72-hour watch checkpoint

## No-go / freeze triggers

Use `no_go` or freeze immediately when any of these are true:

- repo-proof fails or was not recorded on the current commit
- preflight fails
- latest signoff recommendation is not `pilot_go`
- latest attestation is missing or file-sourced
- latest protected live health capture is missing, stale, red, or on a different commit
- worker or cron health is red or unavailable
- required live suites did not run cleanly
- any manual attestation item is missing or failed
- any required drill is missing, failed, or stale
- launch mode visibility or audit trail is ambiguous
- privacy export or deletion execution cannot be proven
- report submission does not reliably create moderation work
- admin audit persistence fails

## First cohort activation guardrail

Do not activate the first invite cohort unless `/api/admin/pilot/health` shows:

- `cohort.activationGate.allowed=true`
- `readiness.recommendation=pilot_go`
- no activation blockers in `cohort.activationGate.blockers`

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
3. Verify `/admin/ops` shows the new effective mode and cohort event.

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
2. Re-run repo-proof, preflight, and the live smoke commands.
3. Record the rollback in the next signoff artifact.
