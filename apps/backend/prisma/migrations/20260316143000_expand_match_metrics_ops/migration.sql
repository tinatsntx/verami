ALTER TABLE IF EXISTS "match_system_kpi_daily"
  ADD COLUMN IF NOT EXISTS "date_stake_authorizations" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "no_show_or_failed_dates" INTEGER NOT NULL DEFAULT 0;
