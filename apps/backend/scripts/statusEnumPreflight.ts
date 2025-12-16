#!/usr/bin/env tsx
/**
 * Preflight check for enum migrations.
 * Prints distinct values for key status columns and exits non-zero if unexpected values are present.
 */
import { Client } from "pg";

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("DATABASE_URL is required");
  process.exit(2);
}

type Check = {
  table: string;
  column: string;
  allowed: Set<string>;
};

const checks: Check[] = [
  {
    table: "users",
    column: "plan_status",
    allowed: new Set(["inactive", "active_trial", "active_paid", "past_due", "canceled"]),
  },
  {
    table: "users",
    column: "selfie_status",
    allowed: new Set(["none", "pending", "approved", "rejected"]),
  },
  {
    table: "stake_intents",
    column: "status",
    allowed: new Set(["pending_approval", "authorized", "captured", "voided"]),
  },
];

async function main() {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();

  let unexpected = false;

  for (const check of checks) {
    const { table, column, allowed } = check;
    const { rows } = await client.query(`SELECT DISTINCT ${column} AS value, COUNT(*) as count FROM ${table} GROUP BY ${column}`);
    const values = rows.map((r) => r.value) as Array<string | null>;

    const invalid = values.filter((v) => v === null || v === "" || !allowed.has(String(v)));
    const formatted = values.map((v) => (v === null ? "<NULL>" : String(v)));

    console.log(`[preflight] ${table}.${column} distinct:`, formatted.join(", ") || "<none>");
    if (invalid.length > 0) {
      unexpected = true;
      console.error(`[preflight] unexpected values in ${table}.${column}:`, invalid.map((v) => v ?? "<NULL>").join(", "));
    }
  }

  await client.end();

  if (unexpected) {
    console.error("[preflight] FAIL: unexpected values found. Normalize before running migration.");
    process.exit(1);
  } else {
    console.log("[preflight] OK: all values are within allowed enum sets.");
  }
}

main().catch((err) => {
  console.error("[preflight] error", err);
  process.exit(1);
});
