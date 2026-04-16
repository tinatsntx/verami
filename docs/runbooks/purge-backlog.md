# Runbook: Purge Backlog

## Trigger

- `Artifacts due for purge` reaches the warning or alert threshold.
- `latestJobs.purge` is stale or failed.

## Immediate actions

1. Open `/admin/ops` and confirm which due counts are rising:
   - chemistry photos
   - Face Check media
   - selfie sessions
   - expired exports
2. Check whether cron is running.
3. If the backlog is caused by storage-provider errors, switch affected trust features to a safer mode.

## Recovery

1. Restart cron if it is stopped.
2. Re-run the purge path in a non-dry-run environment after storage access is restored.
3. Watch due counts drop and confirm the latest purge job succeeds.

## Exit criteria

- Backlog falls below the warning threshold.
- Latest purge job status is `SUCCEEDED`.

## Drill evidence

Record the backlog drill in [docs/production/drill-evidence.md](../production/drill-evidence.md) with the backlog count before and after recovery plus the `RetentionJobRun` evidence for the successful purge.
