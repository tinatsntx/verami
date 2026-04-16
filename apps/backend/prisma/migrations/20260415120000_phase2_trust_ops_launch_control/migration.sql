-- CreateEnum
CREATE TYPE "UserModerationState" AS ENUM ('CLEAR', 'RESTRICTED', 'SUSPENDED', 'REVERIFY_REQUIRED');

-- CreateEnum
CREATE TYPE "ModerationCaseSource" AS ENUM ('MEMBER_REPORT', 'SIGNAL_ESCALATION', 'OPS_MANUAL', 'STAKE_DISPUTE');

-- CreateEnum
CREATE TYPE "ModerationCaseSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "ModerationCaseStatus" AS ENUM ('NEW', 'OPEN', 'WAITING_ON_USER', 'RESOLVED', 'REOPENED');

-- CreateEnum
CREATE TYPE "ModerationCaseEventType" AS ENUM (
  'CREATED',
  'ASSIGNED',
  'UNASSIGNED',
  'SEVERITY_CHANGED',
  'NOTE_ADDED',
  'ACTION_APPLIED',
  'RESOLVED',
  'REOPENED'
);

-- CreateEnum
CREATE TYPE "RetentionJobKind" AS ENUM ('PURGE_DUE_ARTIFACTS', 'ACCOUNT_DELETION_PROCESSING');

-- CreateEnum
CREATE TYPE "RetentionJobStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED');

-- AlterTable
ALTER TABLE "users"
  ADD COLUMN "launch_region_key" TEXT,
  ADD COLUMN "moderation_state" "UserModerationState" NOT NULL DEFAULT 'CLEAR',
  ADD COLUMN "moderation_updated_at" TIMESTAMP(3),
  ADD COLUMN "moderation_reason" TEXT;

-- AlterTable
ALTER TABLE "conversation_messages"
  ADD COLUMN "metadata" JSONB;

-- AlterTable
ALTER TABLE "selfie_verification_sessions"
  ADD COLUMN "media_deleted_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "face_check_attempts"
  ADD COLUMN "media_deleted_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "region_launch_configs"
  ADD COLUMN "region_enabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "admits_paused" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "invites_paused" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "new_member_daily_cap" INTEGER,
  ADD COLUMN "active_member_cap" INTEGER,
  ADD COLUMN "fallback_message" TEXT;

-- CreateTable
CREATE TABLE "moderation_cases" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "source" "ModerationCaseSource" NOT NULL,
  "severity" "ModerationCaseSeverity" NOT NULL DEFAULT 'MEDIUM',
  "status" "ModerationCaseStatus" NOT NULL DEFAULT 'NEW',
  "subject_user_id" UUID NOT NULL,
  "reporter_user_id" UUID,
  "assignee_admin_id" TEXT,
  "report_id" UUID,
  "first_queued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "first_assigned_at" TIMESTAMP(3),
  "sla_warn_at" TIMESTAMP(3),
  "sla_due_at" TIMESTAMP(3),
  "resolved_at" TIMESTAMP(3),
  "reopened_at" TIMESTAMP(3),
  "resolution_summary" TEXT,
  "evidence_json" JSONB,
  "metadata" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "moderation_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "moderation_case_events" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "case_id" UUID NOT NULL,
  "type" "ModerationCaseEventType" NOT NULL,
  "actor_id" TEXT,
  "note" TEXT,
  "before" JSONB,
  "after" JSONB,
  "metadata" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "moderation_case_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "retention_job_runs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "kind" "RetentionJobKind" NOT NULL,
  "status" "RetentionJobStatus" NOT NULL DEFAULT 'RUNNING',
  "dry_run" BOOLEAN NOT NULL DEFAULT false,
  "summary" JSONB,
  "error" TEXT,
  "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completed_at" TIMESTAMP(3),
  "created_by" TEXT,

  CONSTRAINT "retention_job_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "moderation_cases_report_id_key" ON "moderation_cases"("report_id");

-- CreateIndex
CREATE INDEX "moderation_cases_status_severity_created_idx"
  ON "moderation_cases"("status", "severity", "created_at");

-- CreateIndex
CREATE INDEX "moderation_cases_subject_created_idx"
  ON "moderation_cases"("subject_user_id", "created_at");

-- CreateIndex
CREATE INDEX "moderation_cases_reporter_created_idx"
  ON "moderation_cases"("reporter_user_id", "created_at");

-- CreateIndex
CREATE INDEX "moderation_case_events_case_created_idx"
  ON "moderation_case_events"("case_id", "created_at");

-- CreateIndex
CREATE INDEX "retention_job_runs_kind_started_idx"
  ON "retention_job_runs"("kind", "started_at");

-- CreateIndex
CREATE INDEX "retention_job_runs_status_started_idx"
  ON "retention_job_runs"("status", "started_at");

-- AddForeignKey
ALTER TABLE "moderation_cases"
  ADD CONSTRAINT "moderation_cases_subject_user_id_fkey"
  FOREIGN KEY ("subject_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_cases"
  ADD CONSTRAINT "moderation_cases_reporter_user_id_fkey"
  FOREIGN KEY ("reporter_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_cases"
  ADD CONSTRAINT "moderation_cases_report_id_fkey"
  FOREIGN KEY ("report_id") REFERENCES "reports"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_case_events"
  ADD CONSTRAINT "moderation_case_events_case_id_fkey"
  FOREIGN KEY ("case_id") REFERENCES "moderation_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;
