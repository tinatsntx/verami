ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "solicitation_strikes" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "last_solicitation_at" TIMESTAMP(3);

CREATE TABLE "moderation_signals" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "kind" TEXT NOT NULL,
  "score" DOUBLE PRECISION NOT NULL,
  "reasons" JSONB,
  "context" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "moderation_signals_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "moderation_signals_user_kind_created_at_idx" ON "moderation_signals"("user_id", "kind", "created_at");

ALTER TABLE "moderation_signals"
  ADD CONSTRAINT "moderation_signals_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "moderation_signal_feedback" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "signal_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "action" TEXT NOT NULL,
  "context" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "moderation_signal_feedback_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "moderation_signal_feedback_signal_created_at_idx"
  ON "moderation_signal_feedback"("signal_id", "created_at");
CREATE INDEX "moderation_signal_feedback_user_created_at_idx"
  ON "moderation_signal_feedback"("user_id", "created_at");

ALTER TABLE "moderation_signal_feedback"
  ADD CONSTRAINT "moderation_signal_feedback_signal_id_fkey"
  FOREIGN KEY ("signal_id") REFERENCES "moderation_signals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "moderation_signal_feedback"
  ADD CONSTRAINT "moderation_signal_feedback_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
