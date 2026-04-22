# Drill Evidence Ledger

Phase 2.10 requires real drill evidence, not a checklist that lives only in docs. Every required drill should be represented in:

- `/admin/ops` via the drill evidence form
- admin audit via `POST /api/admin/release/drills`
- the release evidence JSON bundle
- the human-readable release artifact in `docs/release-signoff/`

## Required drills

Fresh completed evidence is required for:

- verification vendor outage
- report spike
- waitlist-only mode
- worker / cron stopped

Optional only when relevant to the actual environment:

- mistaken invite flood
- purge backlog

## Required fields per drill

Each drill record must include:

- `drillKey`
- `status`
- `environmentLabel`
- `environmentTag`
- `commitSha`
- `operatorName`
- `reviewerName`
- `startedAt`
- `completedAt`
- `triggerMethod`
- `observedState`
- `actionTaken`
- `recoveryConfirmed`
- `evidenceLinks`
- `followUpNotes`
- `recordedAt`
- `releaseMetadata.releaseSha`
- `releaseMetadata.environmentLabel`
- `releaseMetadata.expectedLaunchMode`
- `releaseMetadata.workflowRunId`
- `releaseMetadata.workflowRunUrl`
- `releaseMetadata.dryRun`
- `releaseMetadata.source`

## Deliverable detail

Each required drill should also make the following obvious to an operator reading the record:

- who ran it
- expected behavior
- observed behavior
- outcome: pass, fail, or follow-up required
- rollback or cleanup steps performed

## Evidence expectations

Every required drill should link to concrete evidence from the actual environment:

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
- is older than the required drill recency window
- lacks evidence for trigger, action, and recovery

Use [drill-evidence.example.json](/Users/mstin/code/duet-concierge/docs/production/drill-evidence.example.json) only as a fallback structure for dry-run recovery workflows or workflow file input. The preferred path is to record drills directly in `/admin/ops` so the evidence is immediately captured server-side and tied to the same commit and environment as signoff.
