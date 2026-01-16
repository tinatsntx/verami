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

-- Migrate users.plan_status to enum
ALTER TABLE "users"
  ALTER COLUMN "plan_status" DROP DEFAULT;

ALTER TABLE "users"
  ALTER COLUMN "plan_status" TYPE "PlanStatus" USING
    (CASE
      WHEN "plan_status" IN ('active_trial','active_paid','past_due','canceled') THEN "plan_status"::"PlanStatus"
      ELSE 'inactive'::"PlanStatus"
    END);

ALTER TABLE "users"
  ALTER COLUMN "plan_status" SET DEFAULT 'inactive';

ALTER TABLE "users"
  ALTER COLUMN "selfie_status" DROP DEFAULT;

ALTER TABLE "users"
  ALTER COLUMN "selfie_status" TYPE "SelfieStatus" USING
    (CASE
      WHEN "selfie_status" IN ('pending','approved','rejected') THEN "selfie_status"::"SelfieStatus"
      ELSE 'none'::"SelfieStatus"
    END);

ALTER TABLE "users"
  ALTER COLUMN "selfie_status" SET DEFAULT 'none';

-- Stake intents status enum
ALTER TABLE "stake_intents"
  ALTER COLUMN "status" DROP DEFAULT;

ALTER TABLE "stake_intents"
  ALTER COLUMN "status" TYPE "StakeIntentStatus" USING
    (CASE
      WHEN "status" IN ('authorized','captured','voided') THEN "status"::"StakeIntentStatus"
      ELSE 'pending_approval'::"StakeIntentStatus"
    END);

ALTER TABLE "stake_intents"
  ALTER COLUMN "status" SET DEFAULT 'pending_approval';

-- Indexes for hot paths
CREATE INDEX IF NOT EXISTS users_plan_status_idx ON "users"("plan_status");
CREATE INDEX IF NOT EXISTS date_stakes_match_idx ON "date_stakes"("match_id");
CREATE INDEX IF NOT EXISTS date_stakes_initiator_idx ON "date_stakes"("initiator_id");
CREATE INDEX IF NOT EXISTS date_stakes_counterpart_idx ON "date_stakes"("counterpart_id");
CREATE INDEX IF NOT EXISTS stake_intents_status_updated_idx ON "stake_intents"("status","updated_at");
