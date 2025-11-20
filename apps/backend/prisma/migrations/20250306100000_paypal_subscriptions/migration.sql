ALTER TABLE "users"
  ADD COLUMN "paypal_subscription_id" TEXT,
  ADD COLUMN "paypal_payer_id" TEXT;

CREATE TABLE "paypal_subscriptions" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "subscription_id" TEXT NOT NULL UNIQUE,
  "payer_id" TEXT,
  "status" TEXT NOT NULL,
  "plan_id" TEXT,
  "raw" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE "paypal_subscriptions"
  ADD CONSTRAINT "paypal_subscriptions_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
