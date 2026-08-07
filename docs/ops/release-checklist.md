# Release Checklist

Use this before merging or deploying changes.

## Config and migrations

- [ ] New env vars documented and added to `.env.example`.
- [ ] Migrations reviewed and staged (if any).
- [ ] Backfill or data repair plan documented.
- [ ] `prisma migrate deploy` succeeds before the backend starts. Treat any failed or unapplied migration as a launch blocker; never mark it applied without verifying the schema change itself completed.

## Testing

- [ ] Unit tests relevant to the change.
- [ ] API tests relevant to the change.
- [ ] Smoke tests for core flows.

## Rollout

- [ ] Feature flags or kill switches verified.
- [ ] Rollout plan documented (who, when, where).
- [ ] Monitoring or dashboards prepared.

## Post-ship

- [ ] Verify metrics after release.
- [ ] Confirm no regression reports or alerts.
