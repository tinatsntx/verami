-- AlterTable
ALTER TABLE "User" ADD COLUMN     "launchMode" TEXT,
ADD COLUMN     "launchCheckedAt" TIMESTAMP(3),
ADD COLUMN     "launchRiskFlags" JSONB;

-- CreateTable
CREATE TABLE "WaitlistEntry" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "email" TEXT,
    "phone" TEXT,
    "source" TEXT,
    "ip" TEXT,
    "userAgent" TEXT,
    "ipCountry" TEXT,
    "ipRegion" TEXT,
    "ipCity" TEXT,
    "latTrunc" DOUBLE PRECISION,
    "lngTrunc" DOUBLE PRECISION,
    "zip" TEXT,

    CONSTRAINT "WaitlistEntry_pkey" PRIMARY KEY ("id")
);
