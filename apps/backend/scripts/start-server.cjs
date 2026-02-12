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
  } else {
    process.exit(migrateResult.status ?? 1);
  }
}

startServer();
