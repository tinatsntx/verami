#!/usr/bin/env tsx
/**
 * Backfill legacy selfie paths into safe keys.
 * Dry-run (default): counts and sample rows.
 * Apply: tsx apps/backend/scripts/selfieBackfill.ts --apply
 */

import { PrismaClient } from "@prisma/client";
import { normalizeSelfieKey } from "../src/services/selfieStorage.js";

const prisma = new PrismaClient();
const apply = process.argv.includes("--apply");

type Bucket = {
  safe: number;
  converted: number;
  needsReupload: number;
  examples: Array<{ id: string; selfieUrl: string | null }>;
};

const users: Bucket = { safe: 0, converted: 0, needsReupload: 0, examples: [] };
const sessions: Bucket = { safe: 0, converted: 0, needsReupload: 0, examples: [] };

function classify(value: string | null | undefined, userId?: string) {
  if (!value) {
    return { state: "missing" as const };
  }
  try {
    const { key, legacy } = normalizeSelfieKey(value, userId);
    return { state: legacy ? "convert" : "safe", key };
  } catch {
    return { state: "needs_reupload" as const };
  }
}

async function processUsers() {
  const rows = await prisma.user.findMany({
    where: { selfieUrl: { not: null } },
    select: { id: true, selfieUrl: true },
  });

  for (const row of rows) {
    const result = classify(row.selfieUrl, row.id);
    if (result.state === "safe") {
      users.safe++;
    } else if (result.state === "convert" && result.key) {
      users.converted++;
      if (apply && row.selfieUrl !== result.key) {
        await prisma.user.update({
          where: { id: row.id },
          data: { selfieUrl: result.key },
        });
      }
      if (users.examples.length < 5) {
        users.examples.push({ id: row.id, selfieUrl: row.selfieUrl });
      }
    } else if (result.state === "needs_reupload") {
      users.needsReupload++;
      if (users.examples.length < 5) {
        users.examples.push({ id: row.id, selfieUrl: row.selfieUrl });
      }
    }
  }
}

async function processSessions() {
  const rows = await prisma.selfieVerificationSession.findMany({
    where: { selfieUrl: { not: null } },
    select: { id: true, userId: true, selfieUrl: true },
  });

  for (const row of rows) {
    const result = classify(row.selfieUrl, row.userId);
    if (result.state === "safe") {
      sessions.safe++;
    } else if (result.state === "convert" && result.key) {
      sessions.converted++;
      if (apply && row.selfieUrl !== result.key) {
        await prisma.selfieVerificationSession.update({
          where: { id: row.id },
          data: { selfieUrl: result.key },
        });
      }
      if (sessions.examples.length < 5) {
        sessions.examples.push({ id: row.id, selfieUrl: row.selfieUrl });
      }
    } else if (result.state === "needs_reupload") {
      sessions.needsReupload++;
      if (sessions.examples.length < 5) {
        sessions.examples.push({ id: row.id, selfieUrl: row.selfieUrl });
      }
    }
  }
}

async function main() {
  console.log(`[selfie-backfill] starting ${apply ? "APPLY" : "DRY-RUN"}`);
  await processUsers();
  await processSessions();

  console.log("Users:", {
    safe: users.safe,
    converted: users.converted,
    needsReupload: users.needsReupload,
    examples: users.examples,
  });
  console.log("Sessions:", {
    safe: sessions.safe,
    converted: sessions.converted,
    needsReupload: sessions.needsReupload,
    examples: sessions.examples,
  });

  if (!apply) {
    console.log("Dry-run complete. Re-run with --apply to persist conversions.");
  } else {
    console.log("Apply complete.");
  }
}

main()
  .catch((err) => {
    console.error("[selfie-backfill] error", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
