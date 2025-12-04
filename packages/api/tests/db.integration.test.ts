import { beforeAll, describe, expect, test } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { newDb } from "pg-mem";

const migrationsDir = path.join(__dirname, "..", "prisma", "migrations");

describe.skip("database migrations", () => {
  beforeAll(() => {
    if (!fs.existsSync(migrationsDir)) {
      throw new Error("Migrations directory missing");
    }
  });

  test("all migrations run without error", async () => {
    const db = newDb();
    db.public.registerFunction({
      name: "random",
      returns: "float",
      implementation: Math.random
    });
    const migrationFolders = fs.readdirSync(migrationsDir);

    for (const folder of migrationFolders) {
      const sqlPath = path.join(migrationsDir, folder, "migration.sql");
      if (!fs.existsSync(sqlPath)) continue;
      const sql = fs.readFileSync(sqlPath, "utf-8");
      db.public.none(sql);
    }
    const result = db.public.one("SELECT COUNT(*)::int as count FROM \"FeatureFlag\"");
    expect(result.count).toBe(0);
  });
});
