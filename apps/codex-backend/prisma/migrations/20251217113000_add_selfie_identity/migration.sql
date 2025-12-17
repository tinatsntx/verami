-- CreateEnum
CREATE TYPE "SelfieStatus" AS ENUM ('NONE', 'UPLOADING', 'PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "SelfieVerificationSessionStatus" AS ENUM ('ACTIVE', 'COMPLETED');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "selfieStatus" "SelfieStatus" NOT NULL DEFAULT 'NONE',
ADD COLUMN     "selfieReviewReason" TEXT,
ADD COLUMN     "selfieUploadedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "SelfieVerificationSession" (
    "token" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "SelfieVerificationSessionStatus" NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "selfieMimeType" TEXT,
    "selfieData" BYTEA,

    CONSTRAINT "SelfieVerificationSession_pkey" PRIMARY KEY ("token")
);

-- CreateIndex
CREATE INDEX "SelfieVerificationSession_userId_idx" ON "SelfieVerificationSession"("userId");

-- AddForeignKey
ALTER TABLE "SelfieVerificationSession" ADD CONSTRAINT "SelfieVerificationSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

