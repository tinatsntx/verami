import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("Adding key column if missing...");
  await prisma.$executeRawUnsafe(`ALTER TABLE "Experiment" ADD COLUMN IF NOT EXISTS "key" TEXT`);

  console.log("Backfilling legacy keys...");
  await prisma.$executeRawUnsafe(
    `UPDATE "Experiment" SET "key" = 'legacy_' || "id"::text WHERE "key" IS NULL`
  );

  console.log("Marking key as NOT NULL...");
  await prisma.$executeRawUnsafe(`ALTER TABLE "Experiment" ALTER COLUMN "key" SET NOT NULL`);

  console.log("Ensuring variations column...");
  await prisma.$executeRawUnsafe(`ALTER TABLE "Experiment" ADD COLUMN IF NOT EXISTS "variations" JSONB`);
  await prisma.$executeRawUnsafe(`UPDATE "Experiment" SET "variations" = '[]'::jsonb WHERE "variations" IS NULL`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "Experiment" ALTER COLUMN "variations" SET DEFAULT '[]'::jsonb`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "Experiment" ALTER COLUMN "variations" SET NOT NULL`);

  console.log("Ensuring status column...");
  await prisma.$executeRawUnsafe(`ALTER TABLE "Experiment" ADD COLUMN IF NOT EXISTS "status" TEXT`);
  await prisma.$executeRawUnsafe(`UPDATE "Experiment" SET "status" = 'draft' WHERE "status" IS NULL`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "Experiment" ALTER COLUMN "status" SET DEFAULT 'draft'`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "Experiment" ALTER COLUMN "status" SET NOT NULL`);

  console.log("Ensuring ExperimentStatus enum...");
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_type WHERE typname = 'ExperimentStatus'
      ) THEN
        CREATE TYPE "ExperimentStatus" AS ENUM ('draft','running','paused','completed');
      END IF;
    END $$;
  `);
  await prisma.$executeRawUnsafe(`ALTER TABLE "Experiment" ALTER COLUMN "status" DROP DEFAULT`);
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "Experiment" ALTER COLUMN "status" TYPE "ExperimentStatus" USING "status"::"ExperimentStatus"`
  );
  await prisma.$executeRawUnsafe(`ALTER TABLE "Experiment" ALTER COLUMN "status" SET DEFAULT 'draft'::"ExperimentStatus"`);

  console.log("Ensuring uniqueness constraint...");
  await prisma.$executeRawUnsafe(`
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
  `);
}

main()
  .catch((error) => {
    console.error("Failed to patch Experiment key column", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
