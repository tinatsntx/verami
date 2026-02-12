#!/usr/bin/env node

const { spawnSync } = require("node:child_process");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "..");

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
  return combined.includes("error: p3009") || combined.includes("failed migrations in the target database");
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
