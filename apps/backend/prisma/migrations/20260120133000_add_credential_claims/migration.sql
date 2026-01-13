-- Add enums for credential claims if not existing
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'credentialclaimtype') THEN
    CREATE TYPE "CredentialClaimType" AS ENUM ('education', 'employer', 'license');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'credentialclaimstatus') THEN
    CREATE TYPE "CredentialClaimStatus" AS ENUM ('unverified', 'pending', 'verified', 'rejected');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'credentialclaimmethod') THEN
    CREATE TYPE "CredentialClaimMethod" AS ENUM ('domain_email', 'self_attested');
  END IF;
END $$;

CREATE TABLE "credential_claims" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "type" "CredentialClaimType" NOT NULL,
  "label" TEXT NOT NULL,
  "domain" TEXT,
  "license_state" TEXT,
  "license_number" TEXT,
  "status" "CredentialClaimStatus" NOT NULL DEFAULT 'unverified',
  "method" "CredentialClaimMethod" NOT NULL,
  "verification_email" TEXT,
  "verification_token_hash" TEXT,
  "verification_token_expires_at" TIMESTAMP(3),
  "verification_email_sent_at" TIMESTAMP(3),
  "verified_at" TIMESTAMP(3),
  "meta" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "credential_claims_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "credential_claims"
  ADD CONSTRAINT "credential_claims_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "credential_claims_user_status_idx" ON "credential_claims"("user_id", "status");
CREATE INDEX "credential_claims_token_hash_idx" ON "credential_claims"("verification_token_hash");
