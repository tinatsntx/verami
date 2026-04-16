#!/usr/bin/env node

const { spawnSync } = require("node:child_process");

const REQUIRED_FILES = ["apps/web/tests/e2e/waitlist.live.spec.ts"];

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
  const { status, tests } = runPlaywright();
  if (!tests.length) {
    console.error("[required-live-suites] FAIL");
    console.error("No live Playwright tests were collected.");
    process.exit(1);
  }

  const missingFiles = REQUIRED_FILES.filter((requiredFile) => !tests.some((test) => test.file === requiredFile));
  const nonPassingTests = tests.filter((test) => test.status !== "passed");

  if (status !== 0 || missingFiles.length || nonPassingTests.length) {
    console.error("[required-live-suites] FAIL");
    for (const file of missingFiles) {
      console.error(` - required suite missing: ${file}`);
    }
    for (const test of nonPassingTests) {
      console.error(` - ${test.file} :: ${test.title} -> ${test.status}`);
    }
    process.exit(1);
  }

  console.log("[required-live-suites] PASS");
  for (const test of tests) {
    console.log(` - ${test.file} :: ${test.title} -> ${test.status}`);
  }
}

main();
