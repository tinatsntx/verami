# Enum Preflight & Safe Migration

Goal: prevent enum migrations from failing due to unexpected status strings.

## Preflight check (run before deploy)
```
DATABASE_URL=postgres://... npm run tsx apps/backend/scripts/statusEnumPreflight.ts
```
- Checks distinct values for:
  - `users.plan_status` (allowed: inactive, active_trial, active_paid, past_due, canceled)
  - `users.selfie_status` (allowed: none, pending, approved, rejected)
  - `stake_intents.status` (allowed: pending_approval, authorized, captured, voided)
- Exits non-zero if any value is null/empty or outside the allowed sets.

## Migration safety
- The migration `20241212_add_status_enums_indexes` now normalizes unexpected/null/empty values to safe defaults before altering columns to enums:
  - `users.plan_status` => `inactive`
  - `users.selfie_status` => `none`
  - `stake_intents.status` => `pending_approval`

## Rollout plan
1) Run the preflight script against production. If it fails, fix offending rows manually or via SQL updates to one of the allowed values.
2) Apply migrations (Prisma deploy). Normalization inside the migration will coerce any remaining unexpected strings to the defaults above.
3) Verify: rerun the preflight script; all distinct values should be within the allowed sets.

## Rollback notes
- If migration fails mid-way, revert to a backup snapshot or `prisma migrate reset` in non-prod.
- Enum types are additive-safe; normalization prevents cast failures. If casts still fail, manually update offending rows and re-run the migration.
