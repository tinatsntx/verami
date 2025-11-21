ALTER TABLE "users"
  ADD COLUMN "phone_number" TEXT,
  ADD COLUMN "phone_verified" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "selfie_status" TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN "selfie_url" TEXT,
  ADD COLUMN "selfie_uploaded_at" TIMESTAMP(3),
  ADD COLUMN "selfie_review_reason" TEXT,
  ADD COLUMN "selfie_last_checked_at" TIMESTAMP(3);

CREATE TABLE "selfie_verification_sessions" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "token" TEXT NOT NULL UNIQUE,
  "status" TEXT NOT NULL DEFAULT 'active',
  "selfie_url" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "completed_at" TIMESTAMP(3),
  CONSTRAINT "selfie_verification_sessions_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
