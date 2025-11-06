CREATE TYPE "Gender" AS ENUM ('woman', 'man', 'nonbinary', 'unspecified');
CREATE TYPE "MatchPolicy" AS ENUM ('women_first', 'either_first', 'prompt_only');
CREATE TYPE "MatchStatus" AS ENUM ('pending', 'active', 'expired', 'unmatched');
CREATE TYPE "ConversationState" AS ENUM ('awaiting_first_message', 'active', 'expired');

ALTER TABLE "User"
  ADD COLUMN "gender" "Gender" NOT NULL DEFAULT 'unspecified',
  ADD COLUMN "incognito" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "OpeningMove" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "promptText" TEXT NOT NULL,
  "idx" INTEGER NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "OpeningMove_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE
);

CREATE UNIQUE INDEX "OpeningMove_user_idx_unique" ON "OpeningMove"("userId", "idx");

CREATE TABLE "Match" (
  "id" TEXT PRIMARY KEY,
  "userAId" TEXT NOT NULL,
  "userBId" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "extendedById" TEXT,
  "policy" "MatchPolicy" NOT NULL,
  "status" "MatchStatus" NOT NULL DEFAULT 'pending',
  "startedViaPromptId" TEXT,
  CONSTRAINT "Match_userA_fkey" FOREIGN KEY ("userAId") REFERENCES "User"("id") ON DELETE CASCADE,
  CONSTRAINT "Match_userB_fkey" FOREIGN KEY ("userBId") REFERENCES "User"("id") ON DELETE CASCADE,
  CONSTRAINT "Match_extendedBy_fkey" FOREIGN KEY ("extendedById") REFERENCES "User"("id") ON DELETE SET NULL,
  CONSTRAINT "Match_startedViaPrompt_fkey" FOREIGN KEY ("startedViaPromptId") REFERENCES "OpeningMove"("id") ON DELETE SET NULL
);

CREATE INDEX "Match_expiresAt_idx" ON "Match"("expiresAt");
CREATE INDEX "Match_status_idx" ON "Match"("status");

CREATE TABLE "Conversation" (
  "id" TEXT PRIMARY KEY,
  "matchId" TEXT NOT NULL UNIQUE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "firstMessageAt" TIMESTAMPTZ,
  "state" "ConversationState" NOT NULL DEFAULT 'awaiting_first_message',
  CONSTRAINT "Conversation_match_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE CASCADE
);
