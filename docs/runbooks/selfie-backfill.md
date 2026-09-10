# Legacy selfie key backfill

Use Node 20/npm 10 from the repository root. Set `DATABASE_URL` explicitly to the intended database.

```sh
npx tsx apps/backend/scripts/selfieBackfill.ts
```

The default is read-only. The report contains counts only, with no user IDs, media paths, or sample rows. The scan uses batches of 200 and accepts only keys belonging to the record's user. Invalid keys need a new upload.

After reviewing the dry run, apply conversions with:

```sh
npx tsx apps/backend/scripts/selfieBackfill.ts --apply
```

Updates compare the stored path with the scanned value so a newer upload is never overwritten. `changedSinceScan` counts skipped concurrent changes. Re-running is safe: canonical keys are left unchanged. This command changes references only and does not move or fetch media.

Admin previews validate the expected user and return `selfie_needs_reupload` when no usable candidate remains after a key validation failure.
