-- Add Stripe membership metadata to users
ALTER TABLE "users"
  ADD COLUMN "stripe_customer_id" TEXT,
  ADD COLUMN "stripe_subscription_id" TEXT;
