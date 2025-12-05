CREATE TABLE "paypal_webhook_events" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "event_id" TEXT NOT NULL UNIQUE,
  "event_type" TEXT,
  "payload_hash" TEXT,
  "processed_at" TIMESTAMP(3),
  "error" TEXT,
  "payload" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
