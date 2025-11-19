ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "passwordHash" TEXT,
  ADD COLUMN IF NOT EXISTS "totpSecret" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'DataExportStatus') THEN
    CREATE TYPE "DataExportStatus" AS ENUM ('pending','ready','expired','failed');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "data_export_jobs" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "status" "DataExportStatus" NOT NULL DEFAULT 'pending',
  "requestedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "completedAt" TIMESTAMPTZ,
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "downloadToken" TEXT UNIQUE,
  "payload" BYTEA,
  "error" TEXT
);

CREATE INDEX IF NOT EXISTS "data_export_jobs_user_status_idx"
  ON "data_export_jobs" ("userId","status");
