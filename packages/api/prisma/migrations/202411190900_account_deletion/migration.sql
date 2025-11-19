-- Add account status columns
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "accountStatus" TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS "deletionRequestedAt" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "deletionExecutableAt" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMPTZ;

CREATE TYPE "AccountStatus" AS ENUM ('active', 'pending_deletion', 'deleted');
ALTER TABLE "User" ALTER COLUMN "accountStatus" TYPE "AccountStatus" USING
  CASE WHEN "accountStatus" IN ('pending_deletion','deleted') THEN "accountStatus"::"AccountStatus" ELSE 'active'::"AccountStatus" END;

CREATE TYPE "AccountDeletionStatus" AS ENUM ('pending','cancelled','completed','blocked');

CREATE TABLE IF NOT EXISTS "account_deletion_requests" (
  "id" TEXT PRIMARY KEY,
  "user_id" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "status" "AccountDeletionStatus" NOT NULL DEFAULT 'pending',
  "actor" TEXT,
  "reason" TEXT,
  "requested_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "executable_at" TIMESTAMPTZ NOT NULL,
  "completed_at" TIMESTAMPTZ,
  "cancelled_at" TIMESTAMPTZ,
  "blocked_at" TIMESTAMPTZ,
  "metadata" JSONB,
  "hash_anchor" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "account_deletion_requests_user_status_idx"
  ON "account_deletion_requests" ("user_id","status");

CREATE TABLE IF NOT EXISTS "account_deletion_audit_log" (
  "id" TEXT PRIMARY KEY,
  "request_id" TEXT NOT NULL REFERENCES "account_deletion_requests"("id") ON DELETE CASCADE,
  "user_id" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "event" TEXT NOT NULL,
  "payload" JSONB,
  "hash" TEXT NOT NULL,
  "prev_hash" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "account_deletion_audit_log_request_idx"
  ON "account_deletion_audit_log" ("request_id");

CREATE INDEX IF NOT EXISTS "account_deletion_audit_log_user_idx"
  ON "account_deletion_audit_log" ("user_id");
