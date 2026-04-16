# Pilot Go / No-Go / Rollback

Use this with `/admin/ops`, the latest persisted release evidence bundle, and the latest 72-hour watch snapshot.

## Real go criteria

Only use `pilot_go` when all are true:

- `npm run release:preflight:live` passed
- `npm run release:go-no-go` completed with recommendation `pilot_go`
- required command lane passed, including `npm run release:live:required`
- named operator and approver attestation are present and backend-captured
- every manual live check is attested `passed`
- protected worker health is visible, fresh, and not red
- protected cron health is visible, fresh, and not red
- protected readiness snapshot is not red
- every required drill is recorded, completed, and inside the recency window
- admin audit persistence succeeded
- `/admin/ops` shows the cohort activation gate as allowed

## Restricted go

Use `pilot_go_with_restrictions` only when the signoff output says so and the cohort remains tightly controlled. Default restrictions:

- `invite_only_small_cohort`
- invite batch cap of 10 to 25
- no automatic expansion
- explicit human approval before batch 2
- same-day freeze path already rehearsed
- Day 0, 24-hour, and 72-hour watch reviews assigned to named owners

## No-go triggers

Use `no_go` when any of these are true:

- preflight fails
- latest signoff is missing or stale
- latest signoff recommendation is not `pilot_go`
- latest attestation is missing or file-sourced
- latest protected live health capture is missing or stale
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

The generic admin controls reject escalation into the first cohort. Activation must go through the explicit Phase 2.7 workflow and confirmation text. Invite campaign creation is also blocked until the gate is clear.

## Watch mode expectations

For the first 72 hours after activation, review:

- onboarding starts and completions
- verification starts and completions
- reports created and escalated
- moderation open cases and SLA breaches
- privacy export and deletion requests
- worker backlog and heartbeat freshness
- cron freshness
- invite redeemed rate
- signoff freshness
- current pilot mode

Minimum review points:

- Day 0
- 24 hours
- 72 hours

## Abort and freeze triggers

Freeze the cohort immediately when any abort threshold is crossed. At minimum:

- worker backlog crosses the configured alert threshold
- reports escalated in 24 hours cross the alert threshold
- moderation SLA breaches cross the alert threshold
- privacy backlog crosses the alert threshold
- worker or cron freshness regresses to red
- signoff freshness regresses beyond the allowed window

## Containment actions

### Switch to waitlist-only

1. Open `/admin/ops`.
2. Use the explicit freeze control with target `waitlist_only`.
3. Verify `/admin/ops` shows the new effective mode and updated cohort event.

### Freeze new admissions

1. Open `/admin/ops`.
2. Use the explicit freeze control with target `pilot_paused`.
2. Confirm new admissions and invite redemption are closed.
3. Keep existing member support surfaces available unless a broader incident requires more containment.

### Stop new invites but keep the active cohort running

1. Open `/admin`.
2. Keep the region in an invite cohort mode.
3. Set `invitesPaused=true`.
4. Confirm the launch audit shows the change.

### Manual-review-only trust fallback

1. Change the affected `TRUST_MODE_*` environment setting to `manual_review_only`.
2. Restart the affected service.
3. Verify `/admin/ops` reflects the degraded state truthfully.

### Revert deploy

1. Roll back backend, worker, cron, and web to the last known-good deploy.
2. Re-run the live smoke commands.
3. Record the rollback in the next signoff artifact.
