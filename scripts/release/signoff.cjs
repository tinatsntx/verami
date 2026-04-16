#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const cwd = process.cwd();
const defaultApiUrl = "https://duet-concierge.onrender.com";
const defaultWebUrl = "https://verami-intake-web-node.onrender.com";
const apiUrl = (process.env.VERAMI_API_URL || defaultApiUrl).replace(/\/+$/, "");
const webUrl = (process.env.VERAMI_WEB_URL || defaultWebUrl).replace(/\/+$/, "");
const reviewer = process.env.RELEASE_SIGNOFF_REVIEWER || process.env.USERNAME || "unknown";
const environmentLabel = process.env.RELEASE_SIGNOFF_ENV_LABEL || new URL(webUrl).hostname;
const adminToken = process.env.RELEASE_SIGNOFF_ADMIN_TOKEN || "";
const recordedAt = new Date().toISOString();
const outputFile =
  process.env.RELEASE_SIGNOFF_OUTPUT ||
  path.join(cwd, "artifacts", "release-signoff", `${recordedAt.slice(0, 10)}-signoff.md`);

const commandSpecs = [
  "npm run lint",
  "npm run typecheck",
  "npm run test",
  "npm run build",
  "npm run test:e2e",
  "npm run test:e2e:live",
  "npm run release:smoke:live",
  "npm run release:smoke:live-ui",
];

function normalizeCheckStatus(value) {
  const normalized = String(value || "not_run").trim().toLowerCase();
  if (["passed", "failed", "skipped", "not_run"].includes(normalized)) {
    return normalized;
  }
  return "not_run";
}

function getManualChecks() {
  return {
    reportToModeration: normalizeCheckStatus(process.env.RELEASE_CHECK_REPORT_TO_MODERATION),
    moderationVisible: normalizeCheckStatus(process.env.RELEASE_CHECK_MODERATION_VISIBLE),
    privacyExport: normalizeCheckStatus(process.env.RELEASE_CHECK_PRIVACY_EXPORT),
    deletionPath: normalizeCheckStatus(process.env.RELEASE_CHECK_DELETION_PATH),
    launchModeChange: normalizeCheckStatus(process.env.RELEASE_CHECK_LAUNCH_MODE_CHANGE),
    trustModeTruthfulness: normalizeCheckStatus(process.env.RELEASE_CHECK_TRUST_MODE_TRUTHFULNESS),
  };
}

function detectMigrationVersion() {
  const envValue = process.env.RELEASE_SIGNOFF_MIGRATION_VERSION;
  if (envValue && envValue.trim()) {
    return envValue.trim();
  }
  const migrationsDir = path.join(cwd, "apps", "backend", "prisma", "migrations");
  if (!fs.existsSync(migrationsDir)) {
    return "unknown";
  }
  const entries = fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  return entries[entries.length - 1] || "unknown";
}

function getCommitSha() {
  const result = spawnSync("git", ["rev-parse", "HEAD"], {
    cwd,
    encoding: "utf8",
  });
  return result.status === 0 ? result.stdout.trim() : "unknown";
}

function runCommand(command) {
  const result = spawnSync(command, {
    cwd,
    shell: true,
    encoding: "utf8",
    maxBuffer: 1024 * 1024 * 20,
    env: process.env,
  });
  const output = `${result.stdout || ""}${result.stderr || ""}`.trim();
  return {
    name: command,
    status: result.status === 0 ? "passed" : "failed",
    output: output.slice(-9000) || null,
  };
}

async function fetchAdminHealth() {
  if (!adminToken) {
    return null;
  }

  const response = await fetch(`${apiUrl}/api/admin/pilot/health`, {
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
  });
  if (!response.ok) {
    throw new Error(`pilot health request failed (${response.status})`);
  }
  return await response.json();
}

async function persistSignoff(payload) {
  if (!adminToken) {
    return { persisted: false, reason: "RELEASE_SIGNOFF_ADMIN_TOKEN missing" };
  }

  const response = await fetch(`${apiUrl}/api/admin/release/signoff`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const text = await response.text();
    return { persisted: false, reason: text || `release signoff write failed (${response.status})` };
  }

  return { persisted: true, reason: null };
}

function buildRecommendation(commands, manualChecks, pilotHealth) {
  const failedCommands = commands.some((command) => command.status !== "passed");
  const manualStatuses = Object.values(manualChecks);
  const incompleteManualChecks = manualStatuses.some((status) => status !== "passed");
  const workerStatus = pilotHealth?.item?.operations?.worker?.status || "alert";
  const cronStatus = pilotHealth?.item?.operations?.cron?.status || "alert";

  if (failedCommands || incompleteManualChecks || workerStatus === "alert" || cronStatus === "alert") {
    return "no_go";
  }
  if (workerStatus === "watch" || cronStatus === "watch") {
    return "pilot_go_with_restrictions";
  }
  return "pilot_go";
}

function buildMarkdown(payload, persistResult, pilotHealth, healthError) {
  const commandLines = payload.commands
    .map((command) => `- ${command.name}: ${command.status}`)
    .join("\n");
  const manualLines = Object.entries(payload.manualChecks)
    .map(([key, value]) => `- ${key}: ${value}`)
    .join("\n");
  const readinessReasons = pilotHealth?.item?.readiness?.reasons || [];

  return `# Release Sign-Off Record (${payload.recordedAt.slice(0, 10)})

## Environment

- Reviewer: ${payload.reviewer}
- Environment: ${payload.environmentLabel}
- Commit SHA: ${payload.commitSha}
- API URL: ${payload.apiUrl}
- Web URL: ${payload.webUrl}
- Migration version: ${payload.migrationVersion}
- Recommendation: ${payload.recommendation}

## Command Results

${commandLines}

## Manual Checks

${manualLines}

## Worker and Cron

- Worker: ${payload.workerHealth.status}${payload.workerHealth.notes ? ` (${payload.workerHealth.notes})` : ""}
- Cron: ${payload.cronHealth.status}${payload.cronHealth.notes ? ` (${payload.cronHealth.notes})` : ""}

## Admin Health

- Launch readiness reasons: ${readinessReasons.length ? readinessReasons.join(" ") : "n/a"}
- Signoff persisted to admin audit: ${persistResult.persisted ? "yes" : `no (${persistResult.reason})`}
- Admin health fetch: ${healthError ? healthError : "ok"}

## Summary

${payload.summary || "No summary provided."}
`;
}

async function main() {
  const commands = commandSpecs.map(runCommand);
  let pilotHealth = null;
  let healthError = null;

  try {
    pilotHealth = await fetchAdminHealth();
  } catch (error) {
    healthError = error instanceof Error ? error.message : String(error);
  }

  const manualChecks = getManualChecks();
  const payload = {
    reviewer,
    environmentLabel,
    commitSha: getCommitSha(),
    apiUrl,
    webUrl,
    migrationVersion: detectMigrationVersion(),
    workerHealth: {
      status: pilotHealth?.item?.operations?.worker?.status === "healthy" ? "green" : pilotHealth?.item?.operations?.worker?.status === "watch" ? "yellow" : "red",
      notes: healthError || pilotHealth?.item?.operations?.worker?.summary || "Admin worker health unavailable",
    },
    cronHealth: {
      status: pilotHealth?.item?.operations?.cron?.status === "healthy" ? "green" : pilotHealth?.item?.operations?.cron?.status === "watch" ? "yellow" : "red",
      notes: healthError || pilotHealth?.item?.operations?.cron?.summary || "Admin cron health unavailable",
    },
    commands,
    manualChecks,
    recommendation: buildRecommendation(commands, manualChecks, pilotHealth),
    summary:
      pilotHealth?.item?.readiness?.reasons?.join(" ") ||
      "Release signoff is blocked until live admin health and manual checks are recorded.",
    recordedAt,
  };

  const persistResult = await persistSignoff(payload);
  const markdown = buildMarkdown(payload, persistResult, pilotHealth, healthError);
  fs.mkdirSync(path.dirname(outputFile), { recursive: true });
  fs.writeFileSync(outputFile, markdown);

  console.log(`[release-signoff] wrote ${outputFile}`);
  console.log(`[release-signoff] recommendation=${payload.recommendation}`);

  if (payload.recommendation === "no_go") {
    process.exit(1);
  }
}

main().catch((error) => {
  console.error("[release-signoff] FAIL");
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
