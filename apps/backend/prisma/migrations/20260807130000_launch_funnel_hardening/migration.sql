ALTER TABLE "credit_ledger"
ADD COLUMN "dedupe_key" TEXT;

WITH ranked_founding_credits AS (
  SELECT
    "id",
    "user_id",
    ROW_NUMBER() OVER (
      PARTITION BY "user_id"
      ORDER BY "created_at" ASC, "id" ASC
    ) AS row_number
  FROM "credit_ledger"
  WHERE "type" = 'FOUNDING'
)
UPDATE "credit_ledger" AS ledger
SET "dedupe_key" = 'founding:' || ranked."user_id"::text
FROM ranked_founding_credits AS ranked
WHERE ledger."id" = ranked."id"
  AND ranked.row_number = 1;

CREATE UNIQUE INDEX "credit_ledger_dedupe_key_key"
ON "credit_ledger"("dedupe_key");

ALTER TABLE "waitlist_entries"
ADD COLUMN "email_key" TEXT,
ADD COLUMN "phone_key" TEXT,
ADD COLUMN "intent" TEXT,
ADD COLUMN "email_consent_at" TIMESTAMP(3);

WITH ranked_waitlist_emails AS (
  SELECT
    "id",
    LOWER(BTRIM("email")) AS normalized_email,
    ROW_NUMBER() OVER (
      PARTITION BY LOWER(BTRIM("email"))
      ORDER BY "created_at" ASC, "id" ASC
    ) AS row_number
  FROM "waitlist_entries"
  WHERE "email" IS NOT NULL
    AND BTRIM("email") <> ''
)
UPDATE "waitlist_entries" AS entry
SET "email_key" = 'email:' || ranked.normalized_email
FROM ranked_waitlist_emails AS ranked
WHERE entry."id" = ranked."id"
  AND ranked.row_number = 1;

WITH ranked_waitlist_phones AS (
  SELECT
    "id",
    REGEXP_REPLACE("phone", '[^0-9+]', '', 'g') AS normalized_phone,
    ROW_NUMBER() OVER (
      PARTITION BY REGEXP_REPLACE("phone", '[^0-9+]', '', 'g')
      ORDER BY "created_at" ASC, "id" ASC
    ) AS row_number
  FROM "waitlist_entries"
  WHERE "phone" IS NOT NULL
    AND BTRIM("phone") <> ''
)
UPDATE "waitlist_entries" AS entry
SET "phone_key" = 'phone:' || ranked.normalized_phone
FROM ranked_waitlist_phones AS ranked
WHERE entry."id" = ranked."id"
  AND ranked.row_number = 1;

CREATE UNIQUE INDEX "waitlist_entries_email_key_key"
ON "waitlist_entries"("email_key");

CREATE UNIQUE INDEX "waitlist_entries_phone_key_key"
ON "waitlist_entries"("phone_key");
