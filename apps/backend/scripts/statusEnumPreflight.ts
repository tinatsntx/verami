#!/usr/bin/env tsx
/**
 * Preflight check for enum migrations.
 * Prints aggregate counts and exits non-zero if unexpected legacy values are present.
 */
import { prisma } from '../src/db/prisma';

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error('DATABASE_URL is required');
  process.exit(2);
}

type Check = {
  table: string;
  column: string;
  allowed: Set<string>;
};

const checks: Check[] = [
  {
    table: 'users',
    column: 'plan_status',
    allowed: new Set(['inactive', 'active_trial', 'active_paid', 'past_due', 'canceled']),
  },
  {
    table: 'users',
    column: 'selfie_status',
    allowed: new Set(['none', 'pending', 'approved', 'rejected']),
  },
  {
    table: 'stake_intents',
    column: 'status',
    allowed: new Set(['pending_approval', 'authorized', 'captured', 'voided']),
  },
];

async function main() {
  let unexpected = false;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    for (const check of checks) {
      const { table, column, allowed } = check;
      const rows = await tx.$queryRawUnsafe<Array<{ value: string | null; count: bigint }>>(
        `SELECT DISTINCT ${column} AS value, COUNT(*) as count FROM ${table} GROUP BY ${column}`,
      );
      const values = rows.map((r) => r.value) as Array<string | null>;

      const invalid = values.filter((v) => v === null || v === '' || !allowed.has(String(v)));
      console.log(`[preflight] ${table}.${column}`, {
        distinctValues: values.length,
        unexpectedValues: invalid.length,
        rows: rows.reduce((sum, row) => sum + Number(row.count), 0),
      });
      if (invalid.length > 0) {
        unexpected = true;
        console.error(
          `[preflight] unexpected legacy status values in ${table}.${column}; review the schema and data.`,
        );
      }
    }
  }, { timeout: 30_000 });

  if (unexpected) {
    console.error('[preflight] FAIL: unexpected legacy values found. Review the schema and data before any migration.');
    process.exitCode = 1;
  } else {
    console.log('[preflight] OK: all values are within allowed enum sets.');
  }
}

main().catch(() => {
  console.error(
    '[preflight] failed; check database access and legacy schema. No raw database errors are logged.',
  );
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
