DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'membershipentitlementstatus') THEN
    CREATE TYPE "MembershipEntitlementStatus" AS ENUM ('INACTIVE', 'ACTIVE');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'membershipsource') THEN
    CREATE TYPE "MembershipSource" AS ENUM ('PAYPAL', 'FOUNDING', 'REFERRAL');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'credittype') THEN
    CREATE TYPE "CreditType" AS ENUM ('FOUNDING', 'REFERRAL', 'REVERSAL');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'referralstatus') THEN
    CREATE TYPE "ReferralStatus" AS ENUM ('PENDING', 'ACCEPTED', 'QUALIFIED', 'REVOKED');
  END IF;
END $$;

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "membership_active_until" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "membership_status" "MembershipEntitlementStatus" NOT NULL DEFAULT 'INACTIVE';
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "membership_source" "MembershipSource";
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "intake_complete" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "last_activity_ip" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "last_activity_user_agent" TEXT;

ALTER TABLE "invites" ADD COLUMN IF NOT EXISTS "referrer_user_id" UUID;

CREATE INDEX "invite_referrer_idx" ON "invites"("referrer_user_id");

ALTER TABLE "invites" ADD CONSTRAINT "invites_referrer_user_id_fkey" FOREIGN KEY ("referrer_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "credit_ledger" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "type" "CreditType" NOT NULL,
  "months_int" INTEGER NOT NULL,
  "metadata_json" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "credit_ledger_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "credit_ledger_user_idx" ON "credit_ledger"("user_id");

ALTER TABLE "credit_ledger" ADD CONSTRAINT "credit_ledger_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "referrals" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "referrer_user_id" UUID NOT NULL,
  "referred_user_id" UUID NOT NULL,
  "invite_id" UUID,
  "status" "ReferralStatus" NOT NULL DEFAULT 'PENDING',
  "qualified_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "referrals_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "referral_referred_unique" ON "referrals"("referred_user_id");
CREATE INDEX "referral_referrer_idx" ON "referrals"("referrer_user_id");

ALTER TABLE "referrals" ADD CONSTRAINT "referrals_referrer_user_id_fkey" FOREIGN KEY ("referrer_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_referred_user_id_fkey" FOREIGN KEY ("referred_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_invite_id_fkey" FOREIGN KEY ("invite_id") REFERENCES "invites"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "user_activity_days" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "day" TIMESTAMP(3) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "user_activity_days_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "user_activity_day_unique" ON "user_activity_days"("user_id", "day");

ALTER TABLE "user_activity_days" ADD CONSTRAINT "user_activity_days_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "referral_config" (
  "region_key" TEXT NOT NULL,
  "founding_months" INTEGER NOT NULL DEFAULT 2,
  "referral_months" INTEGER NOT NULL DEFAULT 1,
  "annual_referral_cap" INTEGER NOT NULL DEFAULT 6,
  "min_active_days" INTEGER NOT NULL DEFAULT 2,
  "min_messages" INTEGER NOT NULL DEFAULT 1,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_by_admin_id" TEXT,

  CONSTRAINT "referral_config_pkey" PRIMARY KEY ("region_key")
);
