# Release Sign-Off Template

Use this as the human-readable companion to the structured JSON inputs and the generated signoff artifact from the managed runner.

## Environment

- Managed runner workflow URL:
- Managed runner workflow run ID:
- Reviewer:
- Operator:
- Approver:
- Environment label:
- Environment tag:
- Commit SHA:
- API URL:
- Web URL:
- Migration version:
- Expected launch mode:
- Observed launch mode:
- Launch posture:
- Authoritative outcome:
- Run mode (`live` | `dry_run`):
- Evidence source:

## Preflight

- `npm run release:doctor`:
- `npm run release:preflight:live`:
- Safe live testing confirmed:
- Safe non-production database confirmed:
- Attestation file:
- Drill evidence file:
- Preflight warnings:

## Required command lane

- `npm run lint`:
- `npm run typecheck`:
- `npm run test`:
- `npm run build`:
- `npm run test:e2e`:
- `npm run release:live:required`:
- `npm run release:smoke:live`:
- `npm run release:smoke:live-ui`:

## Manual checks

- Member login + launch gate:
- Invite and waitlist path:
- Verification status surface:
- Privacy export surface:
- Privacy deletion surface:
- Report submission to moderation case creation:
- Admin ops visibility:
- Worker and cron health visibility:
- Launch mode visibility and audit trail:

## Protected worker and cron health

- Readiness snapshot:
- Readiness reasons:
- Health capture commit SHA:
- Worker status:
- Worker last heartbeat:
- Worker last processed job:
- Worker backlog count:
- Worker failed count:
- Cron status:
- Cron stale task count:
- Cron task details:

## Drill evidence

- Verification vendor outage:
- Report spike:
- Waitlist-only mode:
- Worker / cron stopped:
- Mistaken invite flood:
- Purge backlog:

## Cohort activation and watch mode

- Activation gate allowed:
- Activation blockers:
- Freeze reason:
- Current cohort target size:
- Max invite batch:
- Activation started at:
- Watch window:
- Freeze recommended:
- Launch owner:
- Moderation owner:
- Privacy owner:

## Decision

- Recommendation: `pilot_go` | `pilot_go_with_restrictions` | `no_go`
- Authoritative outcome: `pilot_go` | `no_go/freeze` | `awaiting_operator_dispatch`
- Restrictions:
- Blocking issues:
- Blocker ledger export:
- Decision summary export:
- Follow-up actions:
