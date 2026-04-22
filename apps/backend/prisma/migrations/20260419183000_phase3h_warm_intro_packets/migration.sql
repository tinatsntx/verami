ALTER TABLE "concierge_actions"
ADD COLUMN "workflow_status" TEXT,
ADD COLUMN "audience" TEXT,
ADD COLUMN "member_content_json" JSONB,
ADD COLUMN "updated_by" TEXT;

CREATE INDEX "concierge_actions_type_target_updated_idx"
ON "concierge_actions"("action_type", "target_type", "target_id", "updated_at" DESC);
