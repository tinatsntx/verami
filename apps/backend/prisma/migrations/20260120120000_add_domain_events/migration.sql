CREATE TABLE "domain_events" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "type" TEXT NOT NULL,
  "aggregate_type" TEXT NOT NULL,
  "aggregate_id" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "published_at" TIMESTAMP(3),
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "last_error" TEXT,
  "last_attempt_at" TIMESTAMP(3),

  CONSTRAINT "domain_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "domain_events_publish_created_idx" ON "domain_events"("published_at", "created_at");
CREATE INDEX "domain_events_type_created_idx" ON "domain_events"("type", "created_at");
CREATE INDEX "domain_events_aggregate_idx" ON "domain_events"("aggregate_type", "aggregate_id");
