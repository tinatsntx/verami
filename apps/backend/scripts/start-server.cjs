#!/usr/bin/env node

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "..");
const DEFAULT_AUTO_RESOLVE_MIGRATION = "20260104194500_invite_launch_mode";
const MIGRATION_HISTORY_HEAL_SQL_FILE_BY_MIGRATION = {
  "20260104194500_invite_launch_mode": "prisma/bootstrap_mark_invite_launch_mode_applied.sql",
  "20260105120000_add_referral_credits": "prisma/bootstrap_mark_referral_credits_applied.sql",
  "20260115120000_add_moderation_signals":
    "prisma/bootstrap_mark_moderation_signals_applied.sql",
};

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: projectRoot,
    stdio: "pipe",
    encoding: "utf8",
    env: process.env,
  });

  if (result.stdout) {
    process.stdout.write(result.stdout);
  }
  if (result.stderr) {
    process.stderr.write(result.stderr);
  }

  return result;
}

function isKnownMigrateBlockingError(result) {
  const combined = `${result.stdout ?? ""}\n${result.stderr ?? ""}`.toLowerCase();
  return (
    combined.includes("error: p3009") ||
    combined.includes("failed migrations in the target database") ||
    isMigrationNameUniqueConstraintError(result)
  );
}

function parseFailedMigrationName(result) {
  const combined = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  const fromMessage =
    combined.match(/Migration name:\s*([a-z0-9_]+)/i) ??
    combined.match(/The `([^`]+)` migration started at/i) ??
    combined.match(/with migration_name="([^"]+)"/i);
  return fromMessage ? fromMessage[1] : null;
}

function isMigrationNameUniqueConstraintError(result) {
  const combined = `${result.stdout ?? ""}\n${result.stderr ?? ""}`.toLowerCase();
  return combined.includes("error: p2002") && combined.includes("migration_name");
}

function autoResolveMigrationName() {
  const raw = process.env.PRISMA_AUTO_RESOLVE_FAILED_MIGRATION;
  if (raw && raw.trim()) {
    return raw.trim();
  }
  return DEFAULT_AUTO_RESOLVE_MIGRATION;
}

function migrationHistoryHealSqlFile(migrationName) {
  if (!migrationName) {
    return null;
  }
  return MIGRATION_HISTORY_HEAL_SQL_FILE_BY_MIGRATION[migrationName] ?? null;
}

function isSafeMigrationName(migrationName) {
  return /^[a-z0-9_]+$/i.test(migrationName);
}

function buildGenericMigrationHistoryHealSql(migrationName) {
  return `UPDATE "_prisma_migrations"
SET
  "finished_at" = COALESCE("finished_at", CURRENT_TIMESTAMP),
  "rolled_back_at" = NULL,
  "logs" = NULL,
  "applied_steps_count" = CASE
    WHEN "applied_steps_count" > 0 THEN "applied_steps_count"
    ELSE 1
  END
WHERE "migration_name" = '${migrationName}'
  AND "finished_at" IS NULL;
`;
}

function writeTempMigrationHistoryHealSql(migrationName) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "prisma-heal-"));
  const tempFile = path.join(tempDir, "migration-heal.sql");
  fs.writeFileSync(tempFile, buildGenericMigrationHistoryHealSql(migrationName), "utf8");
  return { tempDir, tempFile };
}

function runDirectMigrationHistoryHeal(migrationName) {
  let healSqlFile = migrationHistoryHealSqlFile(migrationName);
  let tempSqlFileContext = null;
  if (!healSqlFile) {
    if (!isSafeMigrationName(migrationName)) {
      console.warn(
        `[startup] skipping generic migration history heal because migration name '${migrationName}' is not safe.`,
      );
      return false;
    }
    tempSqlFileContext = writeTempMigrationHistoryHealSql(migrationName);
    healSqlFile = tempSqlFileContext.tempFile;
    console.warn(
      `[startup] no dedicated migration history heal SQL for '${migrationName}'; using generic heal.`,
    );
  }

  if (!healSqlFile) {
    return false;
  }

  console.warn(
    `[startup] attempting direct migration history heal for '${migrationName}' using '${healSqlFile}'.`,
  );

  const healResult = run(npxCommand, [
    "prisma",
    "db",
    "execute",
    "--schema",
    "prisma/schema.prisma",
    "--file",
    healSqlFile,
  ]);

  if (tempSqlFileContext) {
    try {
      fs.rmSync(tempSqlFileContext.tempDir, { recursive: true, force: true });
    } catch (cleanupError) {
      console.warn(
        `[startup] failed to clean up temporary migration heal SQL: ${cleanupError?.message ?? cleanupError}`,
      );
    }
  }

  if (healResult.status === 0) {
    console.warn("[startup] direct migration history heal succeeded.");
    return true;
  }

  console.warn("[startup] direct migration history heal failed.");
  return false;
}

function dbPushEnabled() {
  const raw = process.env.PRISMA_DB_PUSH_ON_P3009;
  if (!raw) return false;
  return !["0", "false", "no", "off"].includes(String(raw).toLowerCase());
}

function rcfaBootstrapEnabled() {
  const raw = process.env.PRISMA_RCFA_BOOTSTRAP_ON_P3009;
  if (!raw) return true;
  return !["0", "false", "no", "off"].includes(String(raw).toLowerCase());
}

function startServer() {
  const nodeProcess = spawnSync(process.execPath, ["dist/server.js"], {
    cwd: projectRoot,
    stdio: "inherit",
    env: process.env,
  });

  process.exit(nodeProcess.status ?? 1);
}

const npxCommand = process.platform === "win32" ? "npx.cmd" : "npx";
const migrateResult = run(npxCommand, ["prisma", "migrate", "deploy"]);

if (migrateResult.status !== 0) {
  if (isKnownMigrateBlockingError(migrateResult)) {
    const detectedFailedMigration = parseFailedMigrationName(migrateResult);
    const configuredAutoResolveMigration = autoResolveMigrationName();
    if (
      detectedFailedMigration &&
      detectedFailedMigration !== configuredAutoResolveMigration &&
      runDirectMigrationHistoryHeal(detectedFailedMigration)
    ) {
      console.warn("[startup] retrying prisma migrate deploy after direct migration history heal.");
      const retryAfterDetectedHealResult = run(npxCommand, ["prisma", "migrate", "deploy"]);
      if (retryAfterDetectedHealResult.status === 0) {
        console.warn("[startup] prisma migrate deploy succeeded after direct migration history heal.");
        startServer();
        return;
      }
      console.warn("[startup] prisma migrate deploy retry after detected migration history heal failed; continuing recovery flow.");
    }
    if (
      configuredAutoResolveMigration &&
      (!detectedFailedMigration || detectedFailedMigration === configuredAutoResolveMigration)
    ) {
      console.warn(
        `[startup] attempting to resolve failed migration '${configuredAutoResolveMigration}' as applied before retrying deploy.`,
      );
      const resolveResult = run(npxCommand, [
        "prisma",
        "migrate",
        "resolve",
        "--applied",
        configuredAutoResolveMigration,
      ]);
      if (resolveResult.status === 0) {
        console.warn("[startup] prisma migrate resolve succeeded; retrying prisma migrate deploy.");
        const retryResult = run(npxCommand, ["prisma", "migrate", "deploy"]);
        if (retryResult.status === 0) {
          console.warn("[startup] prisma migrate deploy succeeded after resolve.");
          startServer();
          return;
        }
        const retryDetectedFailedMigration = parseFailedMigrationName(retryResult);
        if (
          retryDetectedFailedMigration &&
          retryDetectedFailedMigration !== configuredAutoResolveMigration &&
          runDirectMigrationHistoryHeal(retryDetectedFailedMigration)
        ) {
          console.warn("[startup] retrying prisma migrate deploy after follow-up migration history heal.");
          const retryAfterFollowUpHealResult = run(npxCommand, ["prisma", "migrate", "deploy"]);
          if (retryAfterFollowUpHealResult.status === 0) {
            console.warn("[startup] prisma migrate deploy succeeded after follow-up migration history heal.");
            startServer();
            return;
          }
          console.warn("[startup] prisma migrate deploy retry after follow-up history heal failed; continuing with fallback startup path.");
        }
        console.warn("[startup] prisma migrate deploy retry failed; continuing with fallback startup path.");
      } else {
        if (
          isMigrationNameUniqueConstraintError(resolveResult) &&
          runDirectMigrationHistoryHeal(configuredAutoResolveMigration)
        ) {
          console.warn("[startup] retrying prisma migrate deploy after direct migration history heal.");
          const retryAfterHealResult = run(npxCommand, ["prisma", "migrate", "deploy"]);
          if (retryAfterHealResult.status === 0) {
            console.warn("[startup] prisma migrate deploy succeeded after direct migration history heal.");
            startServer();
            return;
          }
          console.warn("[startup] prisma migrate deploy retry after history heal failed; continuing with fallback startup path.");
        } else {
          console.warn("[startup] prisma migrate resolve failed; continuing with fallback startup path.");
        }
      }
    } else if (configuredAutoResolveMigration && detectedFailedMigration) {
      console.warn(
        `[startup] detected failed migration '${detectedFailedMigration}' does not match configured auto-resolve migration '${configuredAutoResolveMigration}'.`,
      );
    }

    console.warn(
      "[startup] prisma migrate deploy was blocked by a pre-existing failed migration record (P3009). Continuing startup without applying migrations.",
    );
    if (rcfaBootstrapEnabled()) {
      console.warn("[startup] attempting additive RCFA schema bootstrap via prisma db execute.");
      const bootstrapResult = run(npxCommand, [
        "prisma",
        "db",
        "execute",
        "--schema",
        "prisma/schema.prisma",
        "--file",
        "prisma/bootstrap_rcfa.sql",
      ]);
      if (bootstrapResult.status === 0) {
        console.warn("[startup] RCFA schema bootstrap succeeded.");
      } else {
        console.warn("[startup] RCFA schema bootstrap failed; continuing startup with current schema.");
      }
    }
    if (dbPushEnabled()) {
      console.warn("[startup] attempting full 'prisma db push --skip-generate' (opt-in).");
      const pushResult = run(npxCommand, ["prisma", "db", "push", "--skip-generate"]);
      if (pushResult.status !== 0) {
        console.warn("[startup] prisma db push failed; continuing startup with current schema.");
      }
    }
  } else {
    process.exit(migrateResult.status ?? 1);
  }
}

startServer();
