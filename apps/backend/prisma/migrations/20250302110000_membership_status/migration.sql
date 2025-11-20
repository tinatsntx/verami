-- Add plan_status to users
ALTER TABLE "users"
ADD COLUMN "plan_status" TEXT NOT NULL DEFAULT 'inactive';

-- Track processed Stripe events for idempotency
CREATE TABLE IF NOT EXISTS "stripe_events" (
  "id" TEXT PRIMARY KEY,
  "type" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
