CREATE TABLE "profile_photo_uploads" (
  "storage_key" TEXT NOT NULL,
  "user_id" UUID NOT NULL,
  "cleanup_required" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "profile_photo_uploads_pkey" PRIMARY KEY ("storage_key")
);
CREATE INDEX "profile_photo_uploads_user_idx" ON "profile_photo_uploads"("user_id");
