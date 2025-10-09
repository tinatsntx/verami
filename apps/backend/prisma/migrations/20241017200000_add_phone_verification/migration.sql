-- AlterTable
ALTER TABLE "users"
  ADD COLUMN "phone_verified_at" TIMESTAMP(3),
  ADD COLUMN "phone_carrier_type" TEXT,
  ADD COLUMN "phone_carrier_name" TEXT;

-- CreateTable
CREATE TABLE "phone_verifications" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "phone" TEXT NOT NULL,
  "line_type" TEXT,
  "carrier_name" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "latest_verification_sid" TEXT,
  "latest_check_sid" TEXT,
  "last_code_sent_at" TIMESTAMP(3),
  "verified_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "phone_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "phone_verifications_user_id_key" ON "phone_verifications"("user_id");
CREATE INDEX "phone_verifications_phone_idx" ON "phone_verifications"("phone");

-- AddForeignKey
ALTER TABLE "phone_verifications"
  ADD CONSTRAINT "phone_verifications_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
