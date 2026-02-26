DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'FaceCheckStatus') THEN
    CREATE TYPE "FaceCheckStatus" AS ENUM ('not_started', 'pending', 'passed', 'failed', 'needs_retry');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'FaceCheckMode') THEN
    CREATE TYPE "FaceCheckMode" AS ENUM ('off', 'optional', 'required_for_matching', 'required_for_messaging');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ChemistryStatus') THEN
    CREATE TYPE "ChemistryStatus" AS ENUM ('off', 'pending', 'ready', 'error');
  END IF;
END
$$;

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "facecheck_status" "FaceCheckStatus" NOT NULL DEFAULT 'not_started',
  ADD COLUMN IF NOT EXISTS "facecheck_passed_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "facecheck_mode_override" "FaceCheckMode",
  ADD COLUMN IF NOT EXISTS "face_embedding_json" JSONB,
  ADD COLUMN IF NOT EXISTS "face_embedding_version" TEXT,
  ADD COLUMN IF NOT EXISTS "facecheck_last_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "face_duplicate_risk_score" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "chemistry_status" "ChemistryStatus" NOT NULL DEFAULT 'off',
  ADD COLUMN IF NOT EXISTS "chemistry_tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "chemistry_updated_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "chemistry_embedding_json" JSONB;

CREATE TABLE IF NOT EXISTS "face_check_attempts" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "status" "FaceCheckStatus" NOT NULL DEFAULT 'pending',
  "selfie_keys" JSONB,
  "result_json" JSONB,
  "processing_error" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "face_check_attempts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "face_check_attempts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "chemistry_photos" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "storage_key" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'uploaded',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processed_at" TIMESTAMP(3),
  "delete_at" TIMESTAMP(3),
  CONSTRAINT "chemistry_photos_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chemistry_photos_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "face_check_attempts_user_created_idx"
  ON "face_check_attempts" ("user_id", "created_at");

CREATE INDEX IF NOT EXISTS "chemistry_photos_user_created_idx"
  ON "chemistry_photos" ("user_id", "created_at");
