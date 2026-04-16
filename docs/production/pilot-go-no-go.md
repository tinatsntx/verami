# Pilot Go / No-Go / Rollback

Use this with `/admin/ops` and the latest release signoff record.

## Go criteria

Only use `pilot_go` when all are true:

- `npm run test:e2e:live` passed
- `npm run release:smoke:live` passed
- `npm run release:smoke:live-ui` passed
- worker health is visible and not red
- cron health is visible and not red
- report -> moderation case is proven
- privacy export is proven
- deletion processing is proven in the intended environment
- launch mode is visible and auditable
- trust mode copy is truthful
- all required drills are complete with evidence

## Restricted go

Use `pilot_go_with_restrictions` when core safety is proven but rollout must stay contained, for example:

- invite-only only
- small daily cohort cap
- manual review on selected trust features
- extra moderation coverage window
- backlog monitoring with no expansion until it clears

## No-go triggers

Use `no_go` when any of these are true:

- live signoff is missing, unstable, or failing
- worker or cron health is not visible
- launch mode is ambiguous
- reports are not reliably turning into moderation cases
- export or deletion backlog is not measurable
- trust mode copy overclaims capability
- a required drill is missing or failed

## Containment actions

### Switch to waitlist-only

1. Open `/admin` -> `Pilot`.
2. Apply the `waitlist_only` preset.
3. Verify `/admin/ops` shows `Waitlist only`.

### Freeze new admissions

1. Open `/admin` -> `Pilot`.
2. Apply the `pilot_paused` preset.
3. Confirm admits and invites are closed while existing members still have support surfaces.

### Stop invites but keep support active

1. Open `/admin` -> `Pilot`.
2. Apply `invite_only_small_cohort` or `invite_only_expanded`.
3. Set `invitesPaused=true`.
4. Verify the launch audit shows the change.

### Manual-review-only trust fallback

1. Change the relevant `TRUST_MODE_*` setting to `manual_review_only`.
2. Restart the affected service.
3. Verify `/admin` -> `Trust` and `/admin/ops`.

### Pilot paused declaration

1. Apply the `pilot_paused` preset.
2. Update fallback copy with a truthful member-safe message.
3. Record the change in the release signoff artifact or incident log.

### Revert deploy

1. Roll back backend, worker, cron, and web to the previous known-good deploy.
2. Re-run `npm run release:smoke:live` and `npm run release:smoke:live-ui`.
3. Record the rollback in the next signoff artifact.
