CREATE TYPE "DatePlanDayOfSignalKind" AS ENUM (
  'still_on',
  'running_late',
  'need_new_time',
  'help_me',
  'report_no_show'
);

CREATE TABLE "date_plan_day_of_signals" (
  "id" UUID NOT NULL,
  "plan_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "viewed_at" TIMESTAMP(3),
  "kind" "DatePlanDayOfSignalKind",
  "signaled_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "date_plan_day_of_signals_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "date_plan_day_of_signals_plan_user_key"
  ON "date_plan_day_of_signals"("plan_id", "user_id");

CREATE INDEX "date_plan_day_of_signals_plan_idx"
  ON "date_plan_day_of_signals"("plan_id");

CREATE INDEX "date_plan_day_of_signals_user_idx"
  ON "date_plan_day_of_signals"("user_id");

ALTER TABLE "date_plan_day_of_signals"
  ADD CONSTRAINT "date_plan_day_of_signals_plan_id_fkey"
  FOREIGN KEY ("plan_id") REFERENCES "dates"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "date_plan_day_of_signals"
  ADD CONSTRAINT "date_plan_day_of_signals_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
