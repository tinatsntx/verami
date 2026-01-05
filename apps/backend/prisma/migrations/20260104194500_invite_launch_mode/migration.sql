DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'launchaccessmode') THEN
    CREATE TYPE "LaunchAccessMode" AS ENUM ('WAITLIST_ONLY', 'INVITE_ONLY', 'PUBLIC');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'invitesource') THEN
    CREATE TYPE "InviteSource" AS ENUM ('qr', 'partner', 'manual');
  END IF;
END $$;

ALTER TABLE "users"
  ADD COLUMN "invite_id" UUID,
  ADD COLUMN "invite_consumed_at" TIMESTAMP(3);

CREATE TABLE "region_launch_configs" (
  "region_key" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL,
  "center_lat" DOUBLE PRECISION NOT NULL,
  "center_lng" DOUBLE PRECISION NOT NULL,
  "radius_miles" DOUBLE PRECISION NOT NULL,
  "mode" "LaunchAccessMode" NOT NULL DEFAULT 'INVITE_ONLY',
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_by_admin_id" TEXT,
  "auto_promote_enabled" BOOLEAN NOT NULL DEFAULT false,
  "promote_criteria_json" JSONB
);

CREATE TABLE "invite_campaigns" (
  "id" UUID PRIMARY KEY,
  "name" TEXT NOT NULL,
  "source" "InviteSource" NOT NULL,
  "max_uses" INTEGER,
  "expires_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "invites" (
  "id" UUID PRIMARY KEY,
  "token_hash" TEXT NOT NULL,
  "campaign_id" UUID,
  "max_uses" INTEGER,
  "uses_count" INTEGER NOT NULL DEFAULT 0,
  "expires_at" TIMESTAMP(3),
  "revoked_at" TIMESTAMP(3),
  "intended_email" TEXT,
  "intended_phone" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_by_admin_id" TEXT
);

CREATE UNIQUE INDEX "invites_token_hash_key" ON "invites"("token_hash");
CREATE INDEX "invite_campaign_idx" ON "invites"("campaign_id");

ALTER TABLE "invites"
  ADD CONSTRAINT "invites_campaign_id_fkey"
  FOREIGN KEY ("campaign_id") REFERENCES "invite_campaigns"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "users"
  ADD CONSTRAINT "users_invite_id_fkey"
  FOREIGN KEY ("invite_id") REFERENCES "invites"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "pilot_kpi_daily" (
  "id" TEXT PRIMARY KEY,
  "date" TIMESTAMP(3) NOT NULL,
  "region_key" TEXT NOT NULL,
  "metrics_json" JSONB NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX "pilot_kpi_daily_date_region_key" ON "pilot_kpi_daily"("date", "region_key");
