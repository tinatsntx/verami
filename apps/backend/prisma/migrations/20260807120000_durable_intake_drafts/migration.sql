CREATE TABLE "intake_drafts" (
    "user_id" UUID NOT NULL,
    "payload" JSONB NOT NULL,
    "current_step" TEXT NOT NULL DEFAULT 'account',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "submitted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "intake_drafts_pkey" PRIMARY KEY ("user_id")
);

ALTER TABLE "intake_drafts"
ADD CONSTRAINT "intake_drafts_user_id_fkey"
FOREIGN KEY ("user_id") REFERENCES "users"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
