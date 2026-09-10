# Legacy status enum preflight

This read-only helper checks legacy `users.plan_status`, `users.selfie_status`, and `stake_intents.status` values. Set `DATABASE_URL` explicitly, then run from the repository root:

```sh
npx tsx apps/backend/scripts/statusEnumPreflight.ts
```

The command exits nonzero for values outside the legacy allowed sets. Treat a failure as a schema/data review signal; do not automatically overwrite newer statuses. It prints aggregate counts, with no member rows or unexpected raw values.

The applied migration `20241212_add_status_enums_indexes` remains unchanged. Its existing `CASE` expressions already map unknown legacy values to safe defaults during casting. Historical migration checksums must remain stable; any future migration work needs a new migration and validation against a dedicated test database.
