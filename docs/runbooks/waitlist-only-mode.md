# Runbook: Switch Back To Waitlist-Only

## Use when

- Trust operations are overloaded.
- Verification is degraded.
- Moderation volume is too high for the current pilot staffing level.

## Steps

1. Open `/admin` -> `Pilot`.
2. Set region mode to `WAITLIST_ONLY`.
3. Optionally set `admitsPaused=true` and `invitesPaused=true`.
4. Add a member-safe fallback message.
5. Verify `/v1/launch/status` and `/admin/ops` show the new state.

## Exit criteria

- New users are routed to waitlist instead of admission.
- Existing admitted members continue to function normally.
- Audit trail shows the operator and payload of the change.

## Drill evidence

Record the state change in [docs/production/drill-evidence.md](../production/drill-evidence.md) with the effective launch mode shown in `/admin/ops` and the audit entry from `/admin` -> `Pilot`.
