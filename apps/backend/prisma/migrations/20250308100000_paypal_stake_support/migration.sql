ALTER TABLE "stake_intents"
  ADD COLUMN "provider" TEXT NOT NULL DEFAULT 'paypal',
  ADD COLUMN "paypal_order_id" TEXT,
  ADD COLUMN "paypal_authorization_id" TEXT,
  ALTER COLUMN "stripe_payment_intent_id" DROP NOT NULL,
  ALTER COLUMN "status" SET DEFAULT 'pending_approval',
  ALTER COLUMN "auth_expires_at" DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "stake_intents_paypal_order_id_key" ON "stake_intents"("paypal_order_id");
CREATE UNIQUE INDEX IF NOT EXISTS "stake_intents_paypal_authorization_id_key" ON "stake_intents"("paypal_authorization_id");
CREATE INDEX IF NOT EXISTS "stake_intents_provider_status_idx" ON "stake_intents"("provider", "status");
