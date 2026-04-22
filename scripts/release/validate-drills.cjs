#!/usr/bin/env node

const path = require("node:path");

const {
  DEFAULT_REQUIRED_DRILL_MAX_AGE_HOURS,
  readJsonFile,
  validateDrillEvidence,
} = require("./contract.cjs");
const { getCommitSha } = require("./shared.cjs");

function parseArgs(argv) {
  const args = {
    filePath: null,
    json: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--json") {
      args.json = true;
      continue;
    }
    if (!args.filePath) {
      args.filePath = value;
    }
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.filePath) {
    throw new Error("Usage: npm run release:validate:drills -- path/to/drills.json");
  }

  const file = readJsonFile(args.filePath, "drill evidence file");
  const validation = validateDrillEvidence(file.data, {
    commitSha: getCommitSha(),
    nowIso: new Date().toISOString(),
    maxAgeHours: DEFAULT_REQUIRED_DRILL_MAX_AGE_HOURS,
  });
  const payload = {
    ok: validation.ok,
    file: file.relativePath,
    schemaPath: normalizeSchemaPath("drills.schema.json"),
    normalized: validation.normalized,
    failures: validation.failures,
    warnings: validation.warnings,
  };

  if (args.json) {
    console.log(JSON.stringify(payload));
  } else {
    console.log(`[release-validate-drills] ${payload.ok ? "PASS" : "FAIL"}`);
    console.log(` - file=${payload.file}`);
    console.log(` - schema=${payload.schemaPath}`);
    for (const warning of payload.warnings) {
      console.log(` - warning: ${warning}`);
    }
    for (const failure of payload.failures) {
      console.log(` - failure: ${failure}`);
    }
  }

  if (!payload.ok) {
    process.exit(1);
  }
}

function normalizeSchemaPath(fileName) {
  return path.join("docs", "release-signoff", "schemas", fileName).replace(/\\/g, "/");
}

main();
