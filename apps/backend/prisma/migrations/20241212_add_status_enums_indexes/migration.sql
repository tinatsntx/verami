-- Add enums for plan/selfie/stake statuses if not existing
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'planstatus') THEN
    CREATE TYPE "PlanStatus" AS ENUM ('inactive', 'active_trial', 'active_paid', 'past_due', 'canceled');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'SelfieStatus') THEN
    CREATE TYPE "SelfieStatus" AS ENUM ('none', 'pending', 'approved', 'rejected');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'StakeIntentStatus') THEN
    CREATE TYPE "StakeIntentStatus" AS ENUM ('pending_approval', 'authorized', 'captured', 'voided');
  END IF;
END $$;

-- Normalize existing values to safe defaults before altering column types
UPDATE "users"
SET "plan_status" = 'inactive'
WHERE "plan_status" IS NULL
   OR trim("plan_status") = ''
   OR lower("plan_status") NOT IN ('inactive','active_trial','active_paid','past_due','canceled');

UPDATE "users"
SET "selfie_status" = 'none'
WHERE "selfie_status" IS NULL
   OR trim("selfie_status") = ''
   OR lower("selfie_status") NOT IN ('none','pending','approved','rejected');

UPDATE "stake_intents"
SET "status" = 'pending_approval'
WHERE "status" IS NULL
   OR trim("status") = ''
   OR lower("status") NOT IN ('pending_approval','authorized','captured','voided');

-- Migrate users.plan_status to enum
ALTER TABLE "users"
  ALTER COLUMN "plan_status" TYPE "PlanStatus" USING
    (CASE
      WHEN "plan_status" IN ('active_trial','active_paid','past_due','canceled') THEN "plan_status"::"PlanStatus"
      ELSE 'inactive'::"PlanStatus"
    END);

ALTER TABLE "users"
  ALTER COLUMN "selfie_status" TYPE "SelfieStatus" USING
    (CASE
      WHEN "selfie_status" IN ('pending','approved','rejected') THEN "selfie_status"::"SelfieStatus"
      ELSE 'none'::"SelfieStatus"
    END);

-- Stake intents status enum
ALTER TABLE "stake_intents"
  ALTER COLUMN "status" TYPE "StakeIntentStatus" USING
    (CASE
      WHEN "status" IN ('authorized','captured','voided') THEN "status"::"StakeIntentStatus"
      ELSE 'pending_approval'::"StakeIntentStatus"
    END);

-- Indexes for hot paths
CREATE INDEX IF NOT EXISTS users_plan_status_idx ON "users"("plan_status");
CREATE INDEX IF NOT EXISTS date_stakes_match_idx ON "date_stakes"("match_id");
CREATE INDEX IF NOT EXISTS date_stakes_initiator_idx ON "date_stakes"("initiator_id");
CREATE INDEX IF NOT EXISTS date_stakes_counterpart_idx ON "date_stakes"("counterpart_id");
CREATE INDEX IF NOT EXISTS stake_intents_status_updated_idx ON "stake_intents"("status","updated_at");
