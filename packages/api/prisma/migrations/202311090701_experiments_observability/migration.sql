-- CreateEnum
CREATE TYPE "ExperimentStatus" AS ENUM ('draft', 'running', 'paused', 'completed');

-- AlterTable
ALTER TABLE "Experiment" ADD COLUMN     "key" TEXT,
ADD COLUMN     "status" "ExperimentStatus" NOT NULL DEFAULT 'draft',
ADD COLUMN     "variations" JSONB;

UPDATE "Experiment" SET "key" = COALESCE("name", "id");
UPDATE "Experiment" SET "variations" = COALESCE("variants", '[]'::jsonb);

ALTER TABLE "Experiment" ALTER COLUMN "key" SET NOT NULL;
ALTER TABLE "Experiment" ALTER COLUMN "variations" SET NOT NULL;

ALTER TABLE "Experiment" ADD CONSTRAINT "Experiment_key_key" UNIQUE ("key");

ALTER TABLE "Experiment" DROP COLUMN "variants";

-- AlterTable
ALTER TABLE "ExperimentAssignment" RENAME COLUMN "variant" TO "variation";
