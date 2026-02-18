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

CREATE INDEX IF NOT EXISTS "id_age_check_sessions_user_created_idx" ON "id_age_check_sessions"("user_id", "created_at");
