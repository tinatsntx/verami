#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_API_URL = "https://duet-concierge.onrender.com";
const DEFAULT_WEB_URL = "https://verami-intake-web-node.onrender.com";
const ACK_LIVE = "live_signoff_acknowledged";
const ACK_DB = "non_production_database_confirmed";
const REQUEST_TIMEOUT_MS = Number.parseInt(process.env.RELEASE_PREFLIGHT_TIMEOUT_MS ?? "15000", 10);

const MANUAL_CHECK_KEYS = [
  "memberLoginLaunchGate",
  "inviteWaitlistPath",
  "verificationStatusSurface",
  "privacyExport",
  "privacyDeletion",
  "reportToModerationCase",
  "adminOpsVisibility",
  "workerCronHealthVisibility",
  "launchModeAuditTrail",
];

const DRILL_KEYS = [
  "verification_vendor_outage",
  "report_spike",
  "waitlist_only_mode",
  "worker_cron_stopped",
  "mistaken_invite_flood",
  "purge_backlog",
];

function parseArgs(argv) {
  return {
    json: argv.includes("--json"),
  };
}

function withTimeout(timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return {
    signal: controller.signal,
    clear() {
      clearTimeout(timer);
    },
  };
}

async function fetchJson(url, options = {}) {
  const timeout = withTimeout(REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, { ...options, signal: timeout.signal });
    const raw = await response.text();
    let body = null;
    if (raw.length) {
      try {
        body = JSON.parse(raw);
      } catch {
        throw new Error(`Expected JSON from ${url} but received non-JSON content.`);
      }
    }
    return { response, body };
  } finally {
    timeout.clear();
  }
}

function readJsonFile(filePath, label) {
  if (!filePath || !filePath.trim()) {
    throw new Error(`${label} is required.`);
  }
  const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(process.cwd(), filePath);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`${label} not found at ${absolutePath}.`);
  }
  const raw = fs.readFileSync(absolutePath, "utf8");
  try {
    return { absolutePath, data: JSON.parse(raw) };
  } catch (error) {
    throw new Error(`${label} is not valid JSON (${absolutePath}).`);
  }
}

function ensureString(value, fieldName, failures) {
  if (typeof value !== "string" || !value.trim()) {
    failures.push(`${fieldName} is required.`);
    return null;
  }
  return value.trim();
}

function ensureBoolean(value, fieldName, failures) {
  if (typeof value !== "boolean") {
    failures.push(`${fieldName} must be true or false.`);
    return null;
  }
  return value;
}

function validateAttestation(input) {
  const failures = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { failures: ["Attestation payload must be a JSON object."], attestation: null };
  }

  const manualChecks = input.manualChecks && typeof input.manualChecks === "object" ? input.manualChecks : {};
  for (const key of MANUAL_CHECK_KEYS) {
    if (!manualChecks[key] || typeof manualChecks[key] !== "object") {
      failures.push(`manualChecks.${key} is required in the attestation file.`);
    }
  }

  ensureString(input.operatorName, "attestation.operatorName", failures);
  ensureString(input.approverName, "attestation.approverName", failures);
  ensureString(input.startedAt, "attestation.startedAt", failures);
  ensureString(input.endedAt, "attestation.endedAt", failures);
  ensureBoolean(input.correctUrlsConfirmed, "attestation.correctUrlsConfirmed", failures);
  ensureBoolean(input.correctLaunchModeConfirmed, "attestation.correctLaunchModeConfirmed", failures);
  ensureString(input.expectedLaunchMode, "attestation.expectedLaunchMode", failures);

  return {
    failures,
    attestation: input,
  };
}

function validateDrills(input) {
  const failures = [];
  const items = Array.isArray(input) ? input : Array.isArray(input?.items) ? input.items : null;
  if (!items) {
    return { failures: ["Drill evidence file must be an array or an object with an items array."], drills: [] };
  }

  for (const drillKey of DRILL_KEYS) {
    if (!items.some((item) => item && item.drillKey === drillKey)) {
      failures.push(`drills.${drillKey} is missing from the drill evidence file.`);
    }
  }

  return {
    failures,
    drills: items,
  };
}

function summarizeFailures(failures) {
  return failures.length ? failures.join(" ") : "ok";
}

async function runPreflight() {
  const executedAt = new Date().toISOString();
  const apiUrl = (process.env.VERAMI_API_URL || DEFAULT_API_URL).replace(/\/+$/, "");
  const webUrl = (process.env.VERAMI_WEB_URL || DEFAULT_WEB_URL).replace(/\/+$/, "");
  const environmentLabel = (process.env.RELEASE_SIGNOFF_ENV_LABEL || "").trim();
  const environmentTag = (process.env.RELEASE_SIGNOFF_ENV_TAG || environmentLabel || "unknown").trim();
  const expectedLaunchMode = (process.env.RELEASE_SIGNOFF_EXPECTED_LAUNCH_MODE || "").trim();
  const adminToken = (process.env.RELEASE_SIGNOFF_ADMIN_TOKEN || "").trim();
  const attestationPath = process.env.RELEASE_SIGNOFF_ATTESTATION_FILE || "";
  const drillEvidencePath = process.env.RELEASE_SIGNOFF_DRILL_EVIDENCE_FILE || "";
  const failures = [];
  const warnings = [];
  const requiredEnvironment = [
    "VERAMI_API_URL",
    "VERAMI_WEB_URL",
    "RELEASE_SIGNOFF_ADMIN_TOKEN",
    "RELEASE_SIGNOFF_ENV_LABEL",
    "RELEASE_SIGNOFF_ENV_TAG",
    "RELEASE_SIGNOFF_EXPECTED_LAUNCH_MODE",
    "RELEASE_SIGNOFF_ATTESTATION_FILE",
    "RELEASE_SIGNOFF_DRILL_EVIDENCE_FILE",
    "RELEASE_SIGNOFF_CONFIRM_LIVE",
    "RELEASE_SIGNOFF_CONFIRM_NON_PRODUCTION_DATABASE",
    "DATABASE_URL",
  ];

  ensureString(environmentLabel, "RELEASE_SIGNOFF_ENV_LABEL", failures);
  ensureString(environmentTag, "RELEASE_SIGNOFF_ENV_TAG", failures);
  ensureString(expectedLaunchMode, "RELEASE_SIGNOFF_EXPECTED_LAUNCH_MODE", failures);
  ensureString(adminToken, "RELEASE_SIGNOFF_ADMIN_TOKEN", failures);

  const attestationFile = readJsonFile(attestationPath, "RELEASE_SIGNOFF_ATTESTATION_FILE");
  const drillFile = readJsonFile(drillEvidencePath, "RELEASE_SIGNOFF_DRILL_EVIDENCE_FILE");
  const attestationResult = validateAttestation(attestationFile.data);
  const drillResult = validateDrills(drillFile.data);
  failures.push(...attestationResult.failures, ...drillResult.failures);

  const safeLiveTestingConfirmed = process.env.RELEASE_SIGNOFF_CONFIRM_LIVE === ACK_LIVE;
  const safeDatabaseConfirmed = process.env.RELEASE_SIGNOFF_CONFIRM_NON_PRODUCTION_DATABASE === ACK_DB;

  if (!safeLiveTestingConfirmed) {
    failures.push(
      `RELEASE_SIGNOFF_CONFIRM_LIVE must equal "${ACK_LIVE}" before live signoff can run.`,
    );
  }
  if (!safeDatabaseConfirmed) {
    failures.push(
      `RELEASE_SIGNOFF_CONFIRM_NON_PRODUCTION_DATABASE must equal "${ACK_DB}" before DB-backed live checks can run.`,
    );
  }
  if (!process.env.DATABASE_URL) {
    failures.push("DATABASE_URL is required for DB-backed live verification.");
  }

  let apiHealth = null;
  let webHealth = null;
  let protectedHealth = null;

  try {
    apiHealth = await fetchJson(`${apiUrl}/health/meta`, {
      headers: { Accept: "application/json" },
    });
    if (!apiHealth.response.ok) {
      failures.push(`API health check failed (${apiHealth.response.status}) at ${apiUrl}/health/meta.`);
    }
  } catch (error) {
    failures.push(`API health check failed: ${error instanceof Error ? error.message : String(error)}`);
  }

  try {
    webHealth = await fetchJson(`${webUrl}/health`, {
      headers: { Accept: "application/json" },
    });
    if (!webHealth.response.ok) {
      failures.push(`Web health check failed (${webHealth.response.status}) at ${webUrl}/health.`);
    }
  } catch (error) {
    failures.push(`Web health check failed: ${error instanceof Error ? error.message : String(error)}`);
  }

  try {
    protectedHealth = await fetchJson(`${apiUrl}/api/admin/pilot/health`, {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
    });
    if (!protectedHealth.response.ok) {
      failures.push(
        `Protected pilot health check failed (${protectedHealth.response.status}) at ${apiUrl}/api/admin/pilot/health.`,
      );
    } else {
      const worker = protectedHealth.body?.item?.operations?.worker;
      const cron = protectedHealth.body?.item?.operations?.cron;
      if (!worker || !cron) {
        failures.push("Protected pilot health response is missing worker / cron evidence.");
      }
    }
  } catch (error) {
    failures.push(`Protected pilot health check failed: ${error instanceof Error ? error.message : String(error)}`);
  }

  if (process.env.DATABASE_URL && !/localhost|127\.0\.0\.1|test|qa|stage|staging|dev|nonprod|sandbox/i.test(process.env.DATABASE_URL)) {
    warnings.push(
      "DATABASE_URL does not look obviously non-production. The explicit non-production confirmation is therefore required.",
    );
  }

  return {
    ok: failures.length === 0,
    executedAt,
    apiUrl,
    webUrl,
    environmentLabel,
    environmentTag,
    expectedLaunchMode,
    requiredEnvironment,
    warnings,
    failures,
    safeLiveTestingConfirmed,
    safeDatabaseConfirmed,
    attestationFile: attestationFile.absolutePath,
    drillEvidenceFile: drillFile.absolutePath,
    attestation: attestationResult.attestation,
    drills: drillResult.drills,
    pilotHealth: protectedHealth?.body ?? null,
    summary: summarizeFailures(failures),
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  try {
    const result = await runPreflight();
    if (args.json) {
      console.log(JSON.stringify(result));
    } else {
      console.log(`[release-preflight] ${result.ok ? "PASS" : "FAIL"}`);
      console.log(` - environment=${result.environmentLabel}`);
      console.log(` - expectedLaunchMode=${result.expectedLaunchMode}`);
      console.log(` - attestation=${result.attestationFile}`);
      console.log(` - drills=${result.drillEvidenceFile}`);
      for (const warning of result.warnings) {
        console.log(` - warning: ${warning}`);
      }
      for (const failure of result.failures) {
        console.log(` - missing: ${failure}`);
      }
    }
    if (!result.ok) {
      process.exit(1);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (args.json) {
      console.log(JSON.stringify({ ok: false, failures: [message] }));
    } else {
      console.error(`[release-preflight] FAIL ${message}`);
    }
    process.exit(1);
  }
}

main();
