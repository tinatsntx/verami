#!/usr/bin/env node

const { spawnSync } = require("node:child_process");
const { getReleasePaths, writeJsonFile } = require("./shared.cjs");
const { PHASE_LABEL } = require("./contract.cjs");

const REQUIRED_FILES = ["apps/web/tests/e2e/waitlist.live.spec.ts"];

function parseArgs(argv) {
  return {
    json: argv.includes("--json"),
  };
}

function flattenSuites(suites, output, fileHint = null) {
  for (const suite of suites || []) {
    const file = suite.file || fileHint;
    for (const spec of suite.specs || []) {
      for (const test of spec.tests || []) {
        const lastResult = Array.isArray(test.results) && test.results.length ? test.results[test.results.length - 1] : null;
        output.push({
          file,
          title: spec.title,
          projectName: test.projectName || null,
          status: lastResult?.status || test.expectedStatus || "unknown",
        });
      }
    }
    flattenSuites(suite.suites || [], output, file);
  }
}

function runPlaywright() {
  const result = spawnSync(
    "npx",
    ["playwright", "test", "--config", "playwright.live.config.ts", "--reporter=json"],
    {
      cwd: process.cwd(),
      shell: process.platform === "win32",
      encoding: "utf8",
      maxBuffer: 1024 * 1024 * 20,
      env: process.env,
    },
  );

  const stdout = result.stdout || "";
  let parsed = null;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error(`Could not parse Playwright JSON reporter output.\n${stdout.slice(-4000)}`);
  }

  const tests = [];
  flattenSuites(parsed.suites || [], tests);

  return {
    status: result.status ?? 1,
    tests,
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const { status, tests } = runPlaywright();
  const { liveRequiredOutputFile } = getReleasePaths();
  const missingFiles = REQUIRED_FILES.filter((requiredFile) => !tests.some((test) => test.file === requiredFile));
  const nonPassingTests = tests.filter((test) => test.status !== "passed");
  const payload = {
    phase: PHASE_LABEL,
    generatedAt: new Date().toISOString(),
    ok: status === 0 && missingFiles.length === 0 && nonPassingTests.length === 0 && tests.length > 0,
    requiredFiles: REQUIRED_FILES,
    missingFiles,
    nonPassingTests,
    tests,
  };
  writeJsonFile(liveRequiredOutputFile, payload);

  if (!tests.length) {
    payload.ok = false;
  }

  if (args.json) {
    console.log(JSON.stringify(payload));
  } else if (payload.ok) {
    console.log("[required-live-suites] PASS");
    console.log(` - artifact=${liveRequiredOutputFile}`);
    for (const test of tests) {
      console.log(` - ${test.file} :: ${test.title} -> ${test.status}`);
    }
  } else {
    console.error("[required-live-suites] FAIL");
    console.error(` - artifact=${liveRequiredOutputFile}`);
    if (!tests.length) {
      console.error(" - No live Playwright tests were collected.");
    }
    for (const file of missingFiles) {
      console.error(` - required suite missing: ${file}`);
    }
    for (const test of nonPassingTests) {
      console.error(` - ${test.file} :: ${test.title} -> ${test.status}`);
    }
  }

  if (!payload.ok) {
    process.exit(1);
  }
}

main();
