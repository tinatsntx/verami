-- AlterTable
ALTER TABLE "User"
  ADD COLUMN "phoneNumber" TEXT UNIQUE;

-- CreateEnum
CREATE TYPE "ProxyStatus" AS ENUM ('active', 'closed');

-- CreateTable
CREATE TABLE "ProxySession" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "initiatorId" TEXT NOT NULL,
    "sessionSid" TEXT NOT NULL,
    "participantAId" TEXT NOT NULL,
    "participantBId" TEXT NOT NULL,
    "proxyNumber" TEXT NOT NULL,
    "smsRelay" BOOLEAN NOT NULL DEFAULT true,
    "voiceRelay" BOOLEAN NOT NULL DEFAULT true,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "status" "ProxyStatus" NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    CONSTRAINT "ProxySession_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ProxySession_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "ProxySession_sessionSid_key" ON "ProxySession"("sessionSid");
CREATE INDEX "ProxySession_matchId_status_idx" ON "ProxySession"("matchId", "status");
CREATE INDEX "ProxySession_expiresAt_idx" ON "ProxySession"("expiresAt");
