-- Create concierge snapshots table to persist concierge summaries and extracted profiles
CREATE TABLE "concierge_snapshots" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "email" TEXT NOT NULL,
  "name" TEXT,
  "intake_summary" TEXT,
  "snapshot" JSONB,
  "last_session_at" TIMESTAMPTZ,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "concierge_snapshots_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "concierge_snapshots_email_key" ON "concierge_snapshots" ("email");
