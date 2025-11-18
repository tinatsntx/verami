import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PrismaClient } from "@prisma/client";

async function main() {
  const file = process.argv[2];
  if (!file) {
    throw new Error("Usage: tsx -r dotenv/config scripts/applySqlFile.ts <path-to-sql>");
  }
  const sql = readFileSync(resolve(file), "utf-8");
  const statements = sql
    .split(/;\s*(?:\n|$)/)
    .map((stmt) => stmt.trim())
    .filter(Boolean);

  const prisma = new PrismaClient();
  try {
    for (const stmt of statements) {
      console.log(`Executing: ${stmt.slice(0, 80)}${stmt.length > 80 ? "..." : ""}`);
      await prisma.$executeRawUnsafe(stmt);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error("Failed to apply SQL file", error);
  process.exit(1);
});
