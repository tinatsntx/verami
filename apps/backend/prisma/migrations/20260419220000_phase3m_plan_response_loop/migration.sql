DO $$
BEGIN
  CREATE TYPE "DatePlanResponseIntent" AS ENUM (
    'confirm_interest',
    'need_different_time',
    'need_more_chat_first',
    'not_interested_in_this_plan',
    'ask_concierge_for_help'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END
$$;

ALTER TABLE "dates"
ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "dates"
SET "updated_at" = CURRENT_TIMESTAMP
WHERE "updated_at" IS NULL;

CREATE TABLE IF NOT EXISTS "date_plan_responses" (
  "id" UUID NOT NULL,
  "plan_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "viewed_at" TIMESTAMP(3),
  "intent" "DatePlanResponseIntent",
  "responded_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "date_plan_responses_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "date_plan_responses_plan_user_key"
ON "date_plan_responses"("plan_id", "user_id");

CREATE INDEX IF NOT EXISTS "date_plan_responses_plan_idx"
ON "date_plan_responses"("plan_id");

CREATE INDEX IF NOT EXISTS "date_plan_responses_user_idx"
ON "date_plan_responses"("user_id");

DO $$
BEGIN
  ALTER TABLE "date_plan_responses"
  ADD CONSTRAINT "date_plan_responses_plan_id_fkey"
  FOREIGN KEY ("plan_id") REFERENCES "dates"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END
$$;

DO $$
BEGIN
  ALTER TABLE "date_plan_responses"
  ADD CONSTRAINT "date_plan_responses_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END
$$;
