ALTER TABLE "users"
  ADD COLUMN "launch_mode" TEXT,
  ADD COLUMN "launch_checked_at" TIMESTAMP(3),
  ADD COLUMN "launch_risk_flags" JSONB;

CREATE TABLE "waitlist_entries" (
  "id" TEXT PRIMARY KEY,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "email" TEXT,
  "phone" TEXT,
  "source" TEXT,
  "ip" TEXT,
  "user_agent" TEXT,
  "ip_country" TEXT,
  "ip_region" TEXT,
  "ip_city" TEXT,
  "lat_trunc" DOUBLE PRECISION,
  "lng_trunc" DOUBLE PRECISION,
  "zip" TEXT
);
