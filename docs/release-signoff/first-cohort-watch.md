# First Cohort Watch

Use this only after a real persisted `pilot_go`, `dryRun=false`, and explicit first-cohort activation.

## Checkpoints

Record checkpoints at:

- T+1h
- T+6h
- T+24h
- T+48h
- T+72h

## Minimum review set

At each checkpoint, capture:

- current launch posture
- authoritative outcome and dry-run status
- worker status, backlog, failures, and latest heartbeat
- cron status, stale tasks, backlog, and failures
- verification funnel health
- moderation queue volume, urgent cases, and SLA risk
- privacy export and deletion backlog
- report submission and moderation-case creation health
- admissions mode, invite issuance, and cohort size
- open incidents and whether freeze is recommended

## Immediate freeze triggers

Freeze immediately when any of these are true:

- launch posture changes to `freeze` or `no_go`
- worker or cron health turns red
- protected readiness turns red
- moderation SLA breaches or urgent-case growth exceed the staffed plan
- privacy backlog becomes unsafe
- launch gate, verification, or report-to-moderation paths stop behaving truthfully

## Checkpoint record format

For each checkpoint, note:

- timestamp
- operator
- current commit SHA
- current environment label and tag
- workflow run URL
- recommendation
- authoritative outcome
- restrictions still in force
- notable anomalies
- freeze decision or continue decision

## Command support

`npm run release:watch:first-cohort` provides the current watch snapshot JSON. Use it with `/admin/ops`, the latest persisted release packet export, and the latest decision summary export when writing the checkpoint record.
