-- CreateTable
CREATE TABLE "DateStake" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "matchId" UUID NOT NULL,
    "initiatorId" UUID NOT NULL,
    "counterpartId" UUID NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "status" TEXT NOT NULL,
    "paypalOrderId" TEXT,
    "paypalAuthorizationId" TEXT,
    "graceWindowHours" INTEGER NOT NULL,
    "authorizedAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "ruleOutcome" TEXT,
    "noShowUserId" UUID,
    "initiatorOptIn" BOOLEAN NOT NULL DEFAULT false,
    "counterpartOptIn" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DateStake_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "DateStake" ADD CONSTRAINT "DateStake_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "matches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DateStake" ADD CONSTRAINT "DateStake_initiatorId_fkey" FOREIGN KEY ("initiatorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DateStake" ADD CONSTRAINT "DateStake_counterpartId_fkey" FOREIGN KEY ("counterpartId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
