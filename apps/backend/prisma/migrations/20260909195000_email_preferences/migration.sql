ALTER TABLE "waitlist_entries" ADD COLUMN "email_suppressed_at" TIMESTAMP(3);
CREATE TABLE "email_preferences" (
  "email_hash" TEXT NOT NULL PRIMARY KEY,
  "launch" BOOLEAN NOT NULL DEFAULT false,
  "product" BOOLEAN NOT NULL DEFAULT false,
  "launch_consent_at" TIMESTAMP(3),
  "product_consent_at" TIMESTAMP(3),
  "source" TEXT NOT NULL,
  "notice_version" TEXT NOT NULL,
  "token_version" INTEGER NOT NULL DEFAULT 1,
  "updated_at" TIMESTAMP(3) NOT NULL
);
