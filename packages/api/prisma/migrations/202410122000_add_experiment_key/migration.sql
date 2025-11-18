BEGIN;

ALTER TABLE "Experiment" ADD COLUMN IF NOT EXISTS "key" TEXT;

UPDATE "Experiment"
SET "key" = 'legacy_' || "id"::text
WHERE "key" IS NULL;

ALTER TABLE "Experiment" ALTER COLUMN "key" SET NOT NULL;

ALTER TABLE "Experiment" ADD COLUMN IF NOT EXISTS "variations" JSONB;

UPDATE "Experiment"
SET "variations" = '[]'::jsonb
WHERE "variations" IS NULL;

ALTER TABLE "Experiment" ALTER COLUMN "variations" SET DEFAULT '[]'::jsonb;
ALTER TABLE "Experiment" ALTER COLUMN "variations" SET NOT NULL;

ALTER TABLE "Experiment" ADD COLUMN IF NOT EXISTS "status" TEXT;

UPDATE "Experiment"
SET "status" = 'draft'
WHERE "status" IS NULL;

ALTER TABLE "Experiment" ALTER COLUMN "status" SET DEFAULT 'draft';
ALTER TABLE "Experiment" ALTER COLUMN "status" SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type WHERE typname = 'ExperimentStatus'
  ) THEN
    CREATE TYPE "ExperimentStatus" AS ENUM ('draft','running','paused','completed');
  END IF;
END $$;

ALTER TABLE "Experiment" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "Experiment" ALTER COLUMN "status" TYPE "ExperimentStatus" USING "status"::"ExperimentStatus";
ALTER TABLE "Experiment" ALTER COLUMN "status" SET DEFAULT 'draft'::"ExperimentStatus";

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'Experiment_key_key'
      AND conrelid = '"Experiment"'::regclass
  ) THEN
    ALTER TABLE "Experiment" ADD CONSTRAINT "Experiment_key_key" UNIQUE ("key");
  END IF;
END $$;

COMMIT;
