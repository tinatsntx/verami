# Runbook: Worker or Cron Not Running

## Trigger

- Scheduled retention, deletion, KPI, or pilot-health refresh work stops advancing.
- Latest retention or KPI job timestamp is stale.

## Immediate actions

1. Confirm the Render worker and cron services are running.
2. Check the latest `RetentionJobRun` status in `/admin/ops`.
3. Inspect service logs for boot failures, migration drift, or missing env values.

## Restore

1. Restart the worker or cron service.
2. If startup fails, fix the underlying env or migration issue before retrying.
3. Run the relevant catch-up job once the process is healthy.

## Exit criteria

- Retention and pilot KPI jobs resume.
- Backlog counts stop increasing.
- `/admin/ops` shows fresh job completion timestamps.

## Drill evidence

Record the stopped-process drill in [docs/production/drill-evidence.md](../production/drill-evidence.md) with:

- which path was stopped
- stale task evidence from `/admin/ops`
- restart action
- the first healthy post-recovery timestamp
