# Drill Evidence Ledger

Phase 2.6 requires real drill evidence, not a checklist that lives only in docs. Every required drill should be represented in:

- the structured drill evidence JSON passed to live signoff
- admin audit via `POST /api/admin/release/drills`
- the human-readable release artifact in `docs/release-signoff/`

## Required drills

- verification vendor outage
- report spike
- waitlist-only mode
- worker / cron stopped
- mistaken invite flood
- purge backlog

## Required fields per drill

Each drill record must include:

- `drillKey`
- `status`
- `environmentLabel`
- `operatorName`
- `reviewerName`
- `triggerMethod`
- `observedState`
- `actionTaken`
- `recoveryConfirmed`
- `evidenceLinks`
- `followUpNotes`
- `recordedAt`

## Operator ledger

| Drill | Status | Operator | Reviewer | Trigger method | Observed state | Action taken | Recovery confirmed | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Verification vendor outage | Pending |  |  |  |  |  |  |  |
| Report spike | Pending |  |  |  |  |  |  |  |
| Waitlist-only mode | Pending |  |  |  |  |  |  |  |
| Worker / cron stopped | Pending |  |  |  |  |  |  |  |
| Mistaken invite flood | Pending |  |  |  |  |  |  |  |
| Purge backlog | Pending |  |  |  |  |  |  |  |

## Evidence expectations

Every drill should link to at least one concrete artifact from the actual environment:

- admin audit row
- `/admin/ops` screenshot
- service log or request id
- queue snapshot
- job run id
- release artifact link
- runbook reference used during recovery

## Exit rule

Do not mark the pilot ready while any required drill:

- is missing
- is still `pending`
- is `failed`
- lacks evidence for trigger, action, and recovery

Use [docs/production/drill-evidence.example.json](/Users/mstin/code/duet-concierge/docs/production/drill-evidence.example.json) as the starting structure for the signoff input file.
