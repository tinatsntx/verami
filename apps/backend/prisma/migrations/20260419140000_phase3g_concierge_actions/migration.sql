CREATE TYPE "ConciergeActionTargetType" AS ENUM ('member', 'match');

CREATE TYPE "ConciergeActionStatus" AS ENUM (
  'needs_action',
  'waiting_on_member',
  'resolved',
  'closed',
  'safety_review'
);

CREATE TABLE "concierge_actions" (
  "id" UUID NOT NULL,
  "target_type" "ConciergeActionTargetType" NOT NULL,
  "target_id" UUID NOT NULL,
  "action_type" TEXT NOT NULL,
  "status" "ConciergeActionStatus" NOT NULL DEFAULT 'needs_action',
  "summary" TEXT NOT NULL,
  "body" TEXT,
  "reason_tags_json" JSONB,
  "draft_text" TEXT,
  "created_by" TEXT NOT NULL,
  "assigned_to" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolved_at" TIMESTAMP(3),
  "closed_at" TIMESTAMP(3),

  CONSTRAINT "concierge_actions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "concierge_actions_target_updated_idx"
  ON "concierge_actions"("target_type", "target_id", "updated_at" DESC);

CREATE INDEX "concierge_actions_status_updated_idx"
  ON "concierge_actions"("status", "updated_at" DESC);
