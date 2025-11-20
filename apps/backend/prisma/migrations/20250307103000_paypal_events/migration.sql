CREATE TABLE "paypal_events" (
  "id" TEXT PRIMARY KEY,
  "event_type" TEXT,
  "summary" TEXT,
  "processed" BOOLEAN NOT NULL DEFAULT false,
  "payload" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
