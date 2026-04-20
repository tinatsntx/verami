DO $$
BEGIN
  CREATE TYPE "DatePlanNextStepIntent" AS ENUM (
    'help_me_plan_second_date',
    'i_want_more_chat_first',
    'not_ready_yet',
    'help_me_close_kindly',
    'i_need_concierge_help'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END
$$;

CREATE TABLE IF NOT EXISTS "date_plan_next_steps" (
  "id" UUID NOT NULL,
  "plan_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "viewed_at" TIMESTAMP(3),
  "intent" "DatePlanNextStepIntent",
  "responded_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "date_plan_next_steps_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "date_plan_next_steps_plan_user_key"
ON "date_plan_next_steps"("plan_id", "user_id");

CREATE INDEX IF NOT EXISTS "date_plan_next_steps_plan_idx"
ON "date_plan_next_steps"("plan_id");

CREATE INDEX IF NOT EXISTS "date_plan_next_steps_user_idx"
ON "date_plan_next_steps"("user_id");

DO $$
BEGIN
  ALTER TABLE "date_plan_next_steps"
  ADD CONSTRAINT "date_plan_next_steps_plan_id_fkey"
  FOREIGN KEY ("plan_id") REFERENCES "dates"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END
$$;

DO $$
BEGIN
  ALTER TABLE "date_plan_next_steps"
  ADD CONSTRAINT "date_plan_next_steps_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END
$$;
