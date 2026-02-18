UPDATE "_prisma_migrations"
SET
  "finished_at" = COALESCE("finished_at", CURRENT_TIMESTAMP),
  "rolled_back_at" = NULL,
  "logs" = NULL,
  "applied_steps_count" = CASE
    WHEN "applied_steps_count" > 0 THEN "applied_steps_count"
    ELSE 1
  END
WHERE "migration_name" = '20260105120000_add_referral_credits'
  AND "finished_at" IS NULL;
