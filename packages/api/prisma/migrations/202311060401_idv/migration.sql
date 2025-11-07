-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('pending', 'approved', 'declined');

-- AlterTable User
ALTER TABLE "User"
  ADD COLUMN "verifiedAt" TIMESTAMP(3);

-- CreateTable Consent
CREATE TABLE "Consent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "textVersion" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Consent_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Consent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable VerificationSession
CREATE TABLE "VerificationSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "VerificationStatus" NOT NULL DEFAULT 'pending',
    "regionCode" TEXT,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "scores" JSONB,
    "reasons" JSONB,
    "rawCaptures" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ttlExpiresAt" TIMESTAMP(3) NOT NULL,
    "consentId" TEXT,
    CONSTRAINT "VerificationSession_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "VerificationSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "VerificationSession_consentId_fkey" FOREIGN KEY ("consentId") REFERENCES "Consent"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- Indexes
CREATE INDEX "Consent_userId_type_idx" ON "Consent"("userId", "type");
CREATE INDEX "VerificationSession_userId_status_idx" ON "VerificationSession"("userId", "status");
CREATE INDEX "VerificationSession_ttlExpiresAt_idx" ON "VerificationSession"("ttlExpiresAt");
