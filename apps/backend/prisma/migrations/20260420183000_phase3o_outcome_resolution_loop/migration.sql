DO $$
BEGIN
  CREATE TYPE "DatePlanOutcomeResolutionIntent" AS ENUM (
    'happened_and_interested',
    'happened_not_sure',
    'happened_not_continuing',
    'did_not_happen_need_recovery',
    'did_not_happen_not_continuing',
    'need_concierge_help',
    'felt_unsafe'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END
$$;

CREATE TABLE IF NOT EXISTS "date_plan_outcome_resolutions" (
  "id" UUID NOT NULL,
  "plan_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "viewed_at" TIMESTAMP(3),
  "intent" "DatePlanOutcomeResolutionIntent",
  "responded_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "date_plan_outcome_resolutions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "date_plan_outcome_resolutions_plan_user_key"
ON "date_plan_outcome_resolutions"("plan_id", "user_id");

CREATE INDEX IF NOT EXISTS "date_plan_outcome_resolutions_plan_idx"
ON "date_plan_outcome_resolutions"("plan_id");

CREATE INDEX IF NOT EXISTS "date_plan_outcome_resolutions_user_idx"
ON "date_plan_outcome_resolutions"("user_id");

DO $$
BEGIN
  ALTER TABLE "date_plan_outcome_resolutions"
  ADD CONSTRAINT "date_plan_outcome_resolutions_plan_id_fkey"
  FOREIGN KEY ("plan_id") REFERENCES "dates"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END
$$;

DO $$
BEGIN
  ALTER TABLE "date_plan_outcome_resolutions"
  ADD CONSTRAINT "date_plan_outcome_resolutions_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END
$$;
