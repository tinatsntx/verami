# Selfie Backfill (safe keys)

Goal: normalize legacy selfie paths to safe keys (`selfies/<userId>/<file>`) and flag records that need a re-upload.

## Dry run
```
npm run tsx apps/backend/scripts/selfieBackfill.ts
```
Shows counts for Users and SelfieVerificationSession plus sample records; no writes.

## Apply
```
npm run tsx apps/backend/scripts/selfieBackfill.ts -- --apply
```
Converts convertible legacy paths to safe keys. Records that cannot be normalized remain untouched and will surface `selfie_needs_reupload` when admins attempt to download.

## Notes
- No arbitrary file paths are ever read; only safe keys are honored.
- Admin selfie download returns `selfie_needs_reupload` for unconvertible legacy values so support can prompt a fresh upload.
