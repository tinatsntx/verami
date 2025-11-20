-- Add default payment method tracking
ALTER TABLE "users"
  ADD COLUMN "stripe_default_payment_method_id" TEXT;

-- Table for stake payment intents
CREATE TABLE "stake_intents" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "date_id" UUID,
  "user_id" UUID NOT NULL,
  "amount_cents" INTEGER NOT NULL,
  "currency" TEXT NOT NULL,
  "stripe_payment_intent_id" TEXT NOT NULL UNIQUE,
  "status" TEXT NOT NULL DEFAULT 'hold_placed',
  "auth_expires_at" TIMESTAMP(3) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "stake_intents_user_id_idx" ON "stake_intents"("user_id");
CREATE INDEX "stake_intents_date_id_idx" ON "stake_intents"("date_id");

ALTER TABLE "stake_intents"
  ADD CONSTRAINT "stake_intents_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
