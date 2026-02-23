-- CreateTable
CREATE TABLE "account_deletion_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "reason" TEXT,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "executable_at" TIMESTAMP(3) NOT NULL,
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "blocked_at" TIMESTAMP(3),
    "force" BOOLEAN NOT NULL DEFAULT false,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "account_deletion_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "account_data_export_jobs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ready',
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "download_token" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "account_data_export_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_account_deletion_request_user_status"
ON "account_deletion_requests"("user_id", "status");

-- CreateIndex
CREATE INDEX "idx_account_deletion_request_due"
ON "account_deletion_requests"("status", "executable_at");

-- CreateIndex
CREATE INDEX "idx_account_data_export_user_requested"
ON "account_data_export_jobs"("user_id", "requested_at");

-- CreateIndex
CREATE UNIQUE INDEX "account_data_export_jobs_download_token_key"
ON "account_data_export_jobs"("download_token");

-- Trigger updated_at refresh
CREATE OR REPLACE FUNCTION set_account_deletion_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_account_deletion_requests_updated_at
BEFORE UPDATE ON "account_deletion_requests"
FOR EACH ROW EXECUTE PROCEDURE set_account_deletion_updated_at();

CREATE TRIGGER trg_account_data_export_jobs_updated_at
BEFORE UPDATE ON "account_data_export_jobs"
FOR EACH ROW EXECUTE PROCEDURE set_account_deletion_updated_at();
