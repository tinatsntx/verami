# Runbook: Mistaken Invite Flood

## Trigger

- Bad campaign config or operator error issues too many invites.

## Immediate actions

1. Open `/admin` -> `Pilot`.
2. Set `invitesPaused=true`.
3. If needed, also set `admitsPaused=true` or move the region to `WAITLIST_ONLY`.
4. Add a fallback message explaining that the cohort is temporarily paused.

## Contain

1. Revoke or expire the affected invite campaign.
2. Audit recent invite creation and redemption counts.
3. Review whether any members were admitted beyond the intended cohort cap.

## Exit criteria

- No new invites can be redeemed unintentionally.
- A corrected campaign or region state is in place and audited.

## Drill evidence

Record the containment drill in [docs/production/drill-evidence.md](../production/drill-evidence.md) with invite pause evidence, the corrected cohort state, and the relevant launch audit row.
