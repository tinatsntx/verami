#!/usr/bin/env node

const path = require("node:path");
const { spawnSync } = require("node:child_process");

const result = spawnSync(process.execPath, [path.join("scripts", "release", "signoff.cjs")], {
  cwd: process.cwd(),
  stdio: "inherit",
  env: process.env,
});

process.exit(result.status ?? 1);
