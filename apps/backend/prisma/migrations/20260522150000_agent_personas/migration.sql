ALTER TABLE "face_check_attempts"
  ADD COLUMN IF NOT EXISTS "score" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "reason_codes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "review_token" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "face_check_attempts_review_token_key"
  ON "face_check_attempts" ("review_token")
  WHERE "review_token" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "agent_suggestions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "member_id" UUID NOT NULL,
  "type" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "rationales" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "tracking_id" TEXT NOT NULL,
  "requires_confirm" BOOLEAN NOT NULL DEFAULT true,
  "context_json" JSONB,
  "flag_snapshot_json" JSONB,
  "copy_variants_version" TEXT NOT NULL DEFAULT 'v1',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "agent_suggestions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "agent_suggestions_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "agent_suggestions_tracking_id_key"
  ON "agent_suggestions" ("tracking_id");
CREATE INDEX IF NOT EXISTS "agent_suggestions_member_created_idx"
  ON "agent_suggestions" ("member_id", "created_at");
CREATE INDEX IF NOT EXISTS "agent_suggestions_type_created_idx"
  ON "agent_suggestions" ("type", "created_at");

CREATE TABLE IF NOT EXISTS "agent_feedback" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "suggestion_id" UUID,
  "tracking_id" TEXT NOT NULL,
  "member_id" UUID NOT NULL,
  "outcome" TEXT NOT NULL,
  "reason" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "agent_feedback_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "agent_feedback_suggestion_id_fkey" FOREIGN KEY ("suggestion_id") REFERENCES "agent_suggestions"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "agent_feedback_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "agent_feedback_member_created_idx"
  ON "agent_feedback" ("member_id", "created_at");
CREATE INDEX IF NOT EXISTS "agent_feedback_tracking_idx"
  ON "agent_feedback" ("tracking_id");

CREATE TABLE IF NOT EXISTS "risk_decisions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "member_id" UUID NOT NULL,
  "action" TEXT NOT NULL,
  "decision" TEXT NOT NULL,
  "enforced" BOOLEAN NOT NULL DEFAULT false,
  "reasons" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "remediations_json" JSONB,
  "context_json" JSONB,
  "flag_snapshot_json" JSONB,
  "threshold_version" TEXT NOT NULL DEFAULT 'v1',
  "cooldown_seconds" INTEGER,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "risk_decisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "risk_decisions_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "risk_decisions_member_created_idx"
  ON "risk_decisions" ("member_id", "created_at");
CREATE INDEX IF NOT EXISTS "risk_decisions_action_decision_created_idx"
  ON "risk_decisions" ("action", "decision", "created_at");
