ALTER TYPE "AccountDeletionStatus" ADD VALUE IF NOT EXISTS 'in_progress';

ALTER TABLE "account_deletion_requests"
  ADD COLUMN IF NOT EXISTS "startedAt" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "force" BOOLEAN NOT NULL DEFAULT false;
