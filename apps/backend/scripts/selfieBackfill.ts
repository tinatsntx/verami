#!/usr/bin/env tsx
import { prisma } from '../src/db/prisma';
import { backfillSelfieKeys } from '../src/services/selfieBackfill';

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL_required');
  const result = await backfillSelfieKeys(prisma, process.argv.includes('--apply'));
  console.log(JSON.stringify(result));
}

main()
  .catch(() => {
    console.error(
      'Selfie backfill failed. Check database access and schema; no row details are logged.',
    );
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
