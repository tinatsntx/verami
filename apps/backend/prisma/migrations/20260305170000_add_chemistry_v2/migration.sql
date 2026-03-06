ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "chemistry_consent_json" JSONB,
  ADD COLUMN IF NOT EXISTS "chemistry_insights_json" JSONB;
