CREATE TABLE IF NOT EXISTS "data_deletion_requests" (
  "id" TEXT PRIMARY KEY,
  "user_id" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "reason" TEXT,
  "requested_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "processed_at" TIMESTAMPTZ,
  "notes" TEXT
);

CREATE INDEX IF NOT EXISTS "data_deletion_requests_user_id_status_idx"
  ON "data_deletion_requests" ("user_id", "status");
