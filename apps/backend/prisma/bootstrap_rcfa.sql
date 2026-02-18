-- RCFA safe bootstrap for environments where Prisma migrate is blocked by historical failures.
-- This script is intentionally additive/idempotent and avoids destructive operations.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
BEGIN
  CREATE TYPE "RcfaForm" AS ENUM ('QUICK', 'FULL');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "RcfaSessionStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'SKIPPED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "RcfaProfileStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED', 'SKIPPED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "RcfaInterpretability" AS ENUM ('INTERPRETABLE', 'CAUTION', 'NOT_INTERPRETABLE');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "RcfaUseStatus" AS ENUM ('ELIGIBLE', 'CAUTION', 'DO_NOT_USE_FOR_MATCHING');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "rcfa_status" "RcfaProfileStatus",
  ADD COLUMN IF NOT EXISTS "rcfa_updated_at" TIMESTAMP(3);

ALTER TABLE "users"
  ALTER COLUMN "rcfa_status" SET DEFAULT 'NOT_STARTED';

UPDATE "users"
SET "rcfa_status" = 'NOT_STARTED'
WHERE "rcfa_status" IS NULL;

ALTER TABLE "users"
  ALTER COLUMN "rcfa_status" SET NOT NULL;

CREATE TABLE IF NOT EXISTS "rcfa_assessment_sessions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "form" "RcfaForm" NOT NULL,
  "status" "RcfaSessionStatus" NOT NULL DEFAULT 'IN_PROGRESS',
  "language" TEXT NOT NULL DEFAULT 'en',
  "seed" INTEGER NOT NULL,
  "total_items" INTEGER NOT NULL,
  "response_count" INTEGER NOT NULL DEFAULT 0,
  "total_response_time_ms" INTEGER NOT NULL DEFAULT 0,
  "median_response_time_ms" INTEGER,
  "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completed_at" TIMESTAMP(3),
  CONSTRAINT "rcfa_assessment_sessions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "rcfa_assessment_sessions_user_status_idx"
  ON "rcfa_assessment_sessions" ("user_id", "status");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'rcfa_assessment_sessions_user_id_fkey'
  ) THEN
    ALTER TABLE "rcfa_assessment_sessions"
      ADD CONSTRAINT "rcfa_assessment_sessions_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "rcfa_assessment_responses" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "session_id" UUID NOT NULL,
  "item_id" TEXT NOT NULL,
  "response_payload" JSONB NOT NULL,
  "response_time_ms" INTEGER,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "rcfa_assessment_responses_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "rcfa_assessment_responses_session_idx"
  ON "rcfa_assessment_responses" ("session_id");

CREATE UNIQUE INDEX IF NOT EXISTS "rcfa_assessment_responses_session_item_key"
  ON "rcfa_assessment_responses" ("session_id", "item_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'rcfa_assessment_responses_session_id_fkey'
  ) THEN
    ALTER TABLE "rcfa_assessment_responses"
      ADD CONSTRAINT "rcfa_assessment_responses_session_id_fkey"
      FOREIGN KEY ("session_id") REFERENCES "rcfa_assessment_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "rcfa_assessment_results" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "session_id" UUID NOT NULL,
  "form" "RcfaForm" NOT NULL,
  "interpretability" "RcfaInterpretability" NOT NULL,
  "use_status" "RcfaUseStatus" NOT NULL,
  "data_quality_score" INTEGER NOT NULL,
  "norm_status" TEXT NOT NULL DEFAULT 'PRE_CALIBRATION',
  "construct_scores" JSONB NOT NULL,
  "preference_profile" JSONB,
  "validity_report" JSONB NOT NULL,
  "profile_summary" JSONB,
  "completed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "rcfa_assessment_results_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "rcfa_assessment_results_user_idx"
  ON "rcfa_assessment_results" ("user_id");

CREATE UNIQUE INDEX IF NOT EXISTS "rcfa_assessment_results_session_id_key"
  ON "rcfa_assessment_results" ("session_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'rcfa_assessment_results_user_id_fkey'
  ) THEN
    ALTER TABLE "rcfa_assessment_results"
      ADD CONSTRAINT "rcfa_assessment_results_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'rcfa_assessment_results_session_id_fkey'
  ) THEN
    ALTER TABLE "rcfa_assessment_results"
      ADD CONSTRAINT "rcfa_assessment_results_session_id_fkey"
      FOREIGN KEY ("session_id") REFERENCES "rcfa_assessment_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "rcfa_compatibility_cache" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_a_id" UUID NOT NULL,
  "user_b_id" UUID NOT NULL,
  "version" TEXT NOT NULL,
  "vector" JSONB NOT NULL,
  "foundational" JSONB NOT NULL,
  "rank_value" DOUBLE PRECISION,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "rcfa_compatibility_cache_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "rcfa_compatibility_cache_pair_version_key"
  ON "rcfa_compatibility_cache" ("user_a_id", "user_b_id", "version");

CREATE INDEX IF NOT EXISTS "rcfa_compatibility_cache_pair_idx"
  ON "rcfa_compatibility_cache" ("user_a_id", "user_b_id");

-- Additional additive bootstraps for schemas introduced after the historical P3009 blocker.
CREATE TABLE IF NOT EXISTS "match_slates" (
  "id" TEXT NOT NULL,
  "user_id" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "generated_at" TIMESTAMP(3) NOT NULL,
  "next_drop_at" TIMESTAMP(3) NOT NULL,
  "tier" TEXT NOT NULL,
  "slate_size" INTEGER NOT NULL,
  "data" JSONB NOT NULL,
  CONSTRAINT "match_slates_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "match_slates_user_id_key" UNIQUE ("user_id"),
  CONSTRAINT "match_slates_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "match_slates_next_drop_at_idx"
  ON "match_slates" ("next_drop_at");

CREATE TABLE IF NOT EXISTS "id_age_check_sessions" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "token" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "provider_check_id" TEXT,
  "age_verified" BOOLEAN,
  "face_match" BOOLEAN,
  "reason_codes" JSONB,
  "media_deleted_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "completed_at" TIMESTAMP(3),
  CONSTRAINT "id_age_check_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "id_age_check_sessions_token_key" UNIQUE ("token"),
  CONSTRAINT "id_age_check_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "id_age_check_sessions_user_created_idx"
  ON "id_age_check_sessions" ("user_id", "created_at");

CREATE TABLE IF NOT EXISTS "conversation_threads" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "kind" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "conversation_threads_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "conversation_threads_user_kind_key" UNIQUE ("user_id", "kind"),
  CONSTRAINT "conversation_threads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "conversation_threads_user_kind_idx"
  ON "conversation_threads" ("user_id", "kind");

CREATE TABLE IF NOT EXISTS "conversation_messages" (
  "id" UUID NOT NULL,
  "thread_id" UUID NOT NULL,
  "role" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "conversation_messages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "conversation_messages_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "conversation_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "conversation_messages_thread_created_idx"
  ON "conversation_messages" ("thread_id", "created_at");
