ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "chemistry_consent_at" TIMESTAMPTZ;

ALTER TABLE "face_check_attempts"
  ADD COLUMN IF NOT EXISTS "challenge_steps" JSONB,
  ADD COLUMN IF NOT EXISTS "step_nonces" JSONB,
  ADD COLUMN IF NOT EXISTS "step_captured_at" JSONB,
  ADD COLUMN IF NOT EXISTS "step_hashes" JSONB,
  ADD COLUMN IF NOT EXISTS "expires_at" TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS "chemistry_scan_sessions" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "token" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "uploaded_count" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "expires_at" TIMESTAMPTZ NOT NULL,
  "completed_at" TIMESTAMPTZ,
  "metadata" JSONB,
  CONSTRAINT "chemistry_scan_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chemistry_scan_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "chemistry_scan_sessions_token_key" ON "chemistry_scan_sessions"("token");
CREATE INDEX IF NOT EXISTS "chemistry_scan_sessions_user_created_idx" ON "chemistry_scan_sessions"("user_id", "created_at");
