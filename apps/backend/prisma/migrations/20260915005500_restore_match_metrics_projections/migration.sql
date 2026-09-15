-- Preserve existing projections while repairing databases initialized from the Prisma datamodel.
CREATE TABLE IF NOT EXISTS "user_match_metrics" (
  "user_id" UUID PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
  "active_days_30" INTEGER NOT NULL DEFAULT 0,
  "chats_opened_30" INTEGER NOT NULL DEFAULT 0,
  "messages_sent_30" INTEGER NOT NULL DEFAULT 0,
  "successful_dates_90" INTEGER NOT NULL DEFAULT 0,
  "no_show_or_failed_dates_90" INTEGER NOT NULL DEFAULT 0,
  "reports_against_90" INTEGER NOT NULL DEFAULT 0,
  "outcome_score" INTEGER NOT NULL DEFAULT 0,
  "computed_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "user_match_metrics_computed_at_idx"
  ON "user_match_metrics" ("computed_at");

CREATE TABLE IF NOT EXISTS "match_system_kpi_daily" (
  "date" DATE PRIMARY KEY,
  "window_days" INTEGER NOT NULL DEFAULT 28,
  "verified_active_users" INTEGER NOT NULL DEFAULT 0,
  "chats_opened" INTEGER NOT NULL DEFAULT 0,
  "matches_with_first_message" INTEGER NOT NULL DEFAULT 0,
  "successful_dates" INTEGER NOT NULL DEFAULT 0,
  "positive_feedback_count" INTEGER NOT NULL DEFAULT 0,
  "hard_no_feedback_count" INTEGER NOT NULL DEFAULT 0,
  "successful_dates_per_100_verified_active_users" NUMERIC(10, 2),
  "computed_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "match_system_kpi_daily_computed_at_idx"
  ON "match_system_kpi_daily" ("computed_at");

ALTER TABLE IF EXISTS "match_system_kpi_daily"
  ADD COLUMN IF NOT EXISTS "date_stake_authorizations" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "no_show_or_failed_dates" INTEGER NOT NULL DEFAULT 0;
