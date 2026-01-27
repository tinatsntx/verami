-- Create enums for RCFA
CREATE TYPE "RcfaForm" AS ENUM ('QUICK', 'FULL');
CREATE TYPE "RcfaSessionStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'SKIPPED');
CREATE TYPE "RcfaProfileStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED', 'SKIPPED');
CREATE TYPE "RcfaInterpretability" AS ENUM ('INTERPRETABLE', 'CAUTION', 'NOT_INTERPRETABLE');
CREATE TYPE "RcfaUseStatus" AS ENUM ('ELIGIBLE', 'CAUTION', 'DO_NOT_USE_FOR_MATCHING');

-- Add user RCFA fields
ALTER TABLE "users"
ADD COLUMN "rcfa_status" "RcfaProfileStatus" NOT NULL DEFAULT 'NOT_STARTED',
ADD COLUMN "rcfa_updated_at" TIMESTAMP(3);

-- RCFA assessment sessions
CREATE TABLE "rcfa_assessment_sessions" (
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

CREATE INDEX "rcfa_assessment_sessions_user_status_idx"
  ON "rcfa_assessment_sessions" ("user_id", "status");

ALTER TABLE "rcfa_assessment_sessions"
  ADD CONSTRAINT "rcfa_assessment_sessions_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RCFA assessment responses
CREATE TABLE "rcfa_assessment_responses" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "session_id" UUID NOT NULL,
  "item_id" TEXT NOT NULL,
  "response_payload" JSONB NOT NULL,
  "response_time_ms" INTEGER,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "rcfa_assessment_responses_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "rcfa_assessment_responses_session_idx"
  ON "rcfa_assessment_responses" ("session_id");

CREATE UNIQUE INDEX "rcfa_assessment_responses_session_item_key"
  ON "rcfa_assessment_responses" ("session_id", "item_id");

ALTER TABLE "rcfa_assessment_responses"
  ADD CONSTRAINT "rcfa_assessment_responses_session_id_fkey"
  FOREIGN KEY ("session_id") REFERENCES "rcfa_assessment_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RCFA assessment results
CREATE TABLE "rcfa_assessment_results" (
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

CREATE INDEX "rcfa_assessment_results_user_idx"
  ON "rcfa_assessment_results" ("user_id");

CREATE UNIQUE INDEX "rcfa_assessment_results_session_id_key"
  ON "rcfa_assessment_results" ("session_id");

ALTER TABLE "rcfa_assessment_results"
  ADD CONSTRAINT "rcfa_assessment_results_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "rcfa_assessment_results"
  ADD CONSTRAINT "rcfa_assessment_results_session_id_fkey"
  FOREIGN KEY ("session_id") REFERENCES "rcfa_assessment_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RCFA compatibility cache
CREATE TABLE "rcfa_compatibility_cache" (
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

CREATE UNIQUE INDEX "rcfa_compatibility_cache_pair_version_key"
  ON "rcfa_compatibility_cache" ("user_a_id", "user_b_id", "version");

CREATE INDEX "rcfa_compatibility_cache_pair_idx"
  ON "rcfa_compatibility_cache" ("user_a_id", "user_b_id");
