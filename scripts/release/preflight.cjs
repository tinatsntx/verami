#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");

const {
  getCommitSha,
  getToolchainStatus,
  getWorktreeStatus,
  loadRepoProofRecord,
  readString,
} = require("./shared.cjs");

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

const REQUIRED_DRILL_KEYS = [
  "verification_vendor_outage",
  "report_spike",
  "waitlist_only_mode",
  "worker_cron_stopped",
];

const OPTIONAL_DRILL_KEYS = [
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

function readTextFileIfExists(filePath) {
  if (!fs.existsSync(filePath)) {
    return null;
  }
  const value = fs.readFileSync(filePath, "utf8").trim();
  return value.length ? value : null;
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
  } catch {
    throw new Error(`${label} is not valid JSON (${absolutePath}).`);
  }
}

function readBoolean(value, fallback = false) {
  return typeof value === "boolean" ? value : fallback;
}

function normalizeEvidenceLinks(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.map(readString).filter(Boolean);
}

function normalizeManualCheck(value) {
  const record = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {
    status: readString(record.status) ?? "not_run",
    notes: readString(record.notes),
    evidenceLinks: normalizeEvidenceLinks(record.evidenceLinks),
  };
}

function normalizeAttestationCapture(input, defaults) {
  const wrapper = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const attestation =
    wrapper.attestation && typeof wrapper.attestation === "object" && !Array.isArray(wrapper.attestation)
      ? wrapper.attestation
      : wrapper;
  const manualChecks =
    wrapper.manualChecks && typeof wrapper.manualChecks === "object" && !Array.isArray(wrapper.manualChecks)
      ? wrapper.manualChecks
      : attestation.manualChecks && typeof attestation.manualChecks === "object" && !Array.isArray(attestation.manualChecks)
        ? attestation.manualChecks
        : {};

  const normalizedManualChecks = {};
  for (const key of MANUAL_CHECK_KEYS) {
    normalizedManualChecks[key] = normalizeManualCheck(manualChecks[key]);
  }

  return {
    schemaVersion: "phase_2_7_attestation",
    environmentLabel: readString(wrapper.environmentLabel) ?? defaults.environmentLabel ?? "unknown",
    environmentTag: readString(wrapper.environmentTag) ?? defaults.environmentTag ?? "unknown",
    recordedAt: readString(wrapper.recordedAt) ?? defaults.recordedAt,
    attestation: {
      operatorName: readString(attestation.operatorName) ?? "unknown",
      operatorRole: readString(attestation.operatorRole),
      approverName: readString(attestation.approverName) ?? "unknown",
      approverRole: readString(attestation.approverRole),
      startedAt: readString(attestation.startedAt) ?? defaults.recordedAt,
      endedAt: readString(attestation.endedAt) ?? defaults.recordedAt,
      correctUrlsConfirmed: readBoolean(attestation.correctUrlsConfirmed),
      correctLaunchModeConfirmed: readBoolean(attestation.correctLaunchModeConfirmed),
      goNoGoCriteriaAcknowledged: readBoolean(attestation.goNoGoCriteriaAcknowledged),
      expectedLaunchMode: readString(attestation.expectedLaunchMode) ?? "unknown",
      observedLaunchMode: readString(attestation.observedLaunchMode),
      notes: readString(attestation.notes),
      evidenceLinks: normalizeEvidenceLinks(attestation.evidenceLinks),
    },
    manualChecks: normalizedManualChecks,
  };
}

function validateAttestationCapture(attestationCapture) {
  const failures = [];

  if (attestationCapture.attestation.operatorName === "unknown") {
    failures.push("Attestation must include operatorName.");
  }
  if (attestationCapture.attestation.approverName === "unknown") {
    failures.push("Attestation must include approverName.");
  }
  if (attestationCapture.attestation.expectedLaunchMode === "unknown") {
    failures.push("Attestation must include expectedLaunchMode.");
  }
  if (!attestationCapture.attestation.startedAt) {
    failures.push("Attestation must include startedAt.");
  }
  if (!attestationCapture.attestation.endedAt) {
    failures.push("Attestation must include endedAt.");
  }

  for (const key of MANUAL_CHECK_KEYS) {
    if (!attestationCapture.manualChecks[key]) {
      failures.push(`manualChecks.${key} is required.`);
    }
  }

  return failures;
}

function normalizeDrillRecord(input, defaults) {
  const record = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  return {
    drillKey: readString(record.drillKey) ?? "unknown",
    status: readString(record.status) ?? "pending",
    environmentLabel: readString(record.environmentLabel) ?? defaults.environmentLabel ?? "unknown",
    operatorName: readString(record.operatorName) ?? "unknown",
    reviewerName: readString(record.reviewerName) ?? "unknown",
    startedAt: readString(record.startedAt) ?? readString(record.recordedAt) ?? defaults.recordedAt,
    completedAt: readString(record.completedAt) ?? readString(record.recordedAt) ?? defaults.recordedAt,
    triggerMethod: readString(record.triggerMethod) ?? "unknown",
    observedState: readString(record.observedState) ?? "unknown",
    actionTaken: readString(record.actionTaken) ?? "unknown",
    recoveryConfirmed: readString(record.recoveryConfirmed) ?? "unknown",
    evidenceLinks: normalizeEvidenceLinks(record.evidenceLinks),
    followUpNotes: readString(record.followUpNotes),
    recordedAt: readString(record.recordedAt) ?? defaults.recordedAt,
  };
}

function validateDrills(rawValue, defaults) {
  const failures = [];
  const items = Array.isArray(rawValue)
    ? rawValue
    : Array.isArray(rawValue?.items)
      ? rawValue.items
      : null;

  if (!items) {
    return {
      failures: ["Drill evidence must be an array or an object with an items array."],
      drills: [],
    };
  }

  const normalized = items.map((item) => normalizeDrillRecord(item, defaults));
  for (const drillKey of REQUIRED_DRILL_KEYS) {
    if (!normalized.some((item) => item.drillKey === drillKey)) {
      failures.push(`drills.${drillKey} is missing from the drill evidence set.`);
    }
  }

  return {
    failures,
    drills: normalized,
  };
}

function summarizeFailures(failures) {
  return failures.length ? failures.join(" ") : "ok";
}

function validateRepoProof(currentCommitSha) {
  const { artifactPath, record } = loadRepoProofRecord();
  const relativeArtifactPath = path.relative(process.cwd(), artifactPath).replace(/\\/g, "/");
  const failures = [];

  if (!record) {
    failures.push(`Repo-proof artifact not found at ${relativeArtifactPath}. Run npm run release:repo-proof first.`);
    return {
      failures,
      record: null,
      artifactPath: relativeArtifactPath,
    };
  }

  if (!record.passed) {
    failures.push("Repo-proof did not pass on the current release SHA.");
  }
  if (record.commitSha !== currentCommitSha) {
    failures.push(`Repo-proof commit SHA ${record.commitSha ?? "unknown"} does not match current HEAD ${currentCommitSha}.`);
  }

  const requiredCommands = ["npm run lint", "npm run typecheck", "npm run test", "npm run build"];
  for (const commandName of requiredCommands) {
    const command = Array.isArray(record.commands)
      ? record.commands.find((item) => item && item.name === commandName)
      : null;
    if (!command) {
      failures.push(`Repo-proof is missing ${commandName}.`);
      continue;
    }
    if (command.status !== "passed") {
      failures.push(`Repo-proof command did not pass: ${commandName}.`);
    }
  }

  return {
    failures,
    record,
    artifactPath: relativeArtifactPath,
  };
}

async function fetchOptionalEvidence(url, adminToken) {
  const result = await fetchJson(url, {
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
  });

  if (!result.response.ok) {
    throw new Error(`Protected evidence request failed (${result.response.status}) at ${url}.`);
  }
  return result.body?.item ?? null;
}

async function resolveAttestationEvidence(input) {
  if (input.attestationFilePath) {
    const file = readJsonFile(input.attestationFilePath, "RELEASE_SIGNOFF_ATTESTATION_FILE");
    const attestationCapture = normalizeAttestationCapture(file.data, input.defaults);
    return {
      source: "file",
      path: file.absolutePath,
      item: attestationCapture,
      failures: validateAttestationCapture(attestationCapture),
    };
  }

  const item = await fetchOptionalEvidence(`${input.apiUrl}/api/admin/release/attestation/latest`, input.adminToken);
  if (!item) {
    return {
      source: "backend_capture",
      path: null,
      item: null,
      failures: ["No captured attestation exists in /api/admin/release/attestation/latest."],
    };
  }

  const attestationCapture = normalizeAttestationCapture(item, input.defaults);
  return {
    source: "backend_capture",
    path: null,
    item: attestationCapture,
    failures: validateAttestationCapture(attestationCapture),
  };
}

async function resolveDrillEvidence(input) {
  if (input.drillFilePath) {
    const file = readJsonFile(input.drillFilePath, "RELEASE_SIGNOFF_DRILL_EVIDENCE_FILE");
    const normalized = validateDrills(file.data, input.defaults);
    return {
      source: "file",
      path: file.absolutePath,
      drills: normalized.drills,
      failures: normalized.failures,
    };
  }

  const item = await fetchOptionalEvidence(`${input.apiUrl}/api/admin/release/drills`, input.adminToken);
  const normalized = validateDrills(item ?? { items: [] }, input.defaults);
  if (!item?.items?.length) {
    normalized.failures.unshift("No captured drill evidence exists in /api/admin/release/drills.");
  }
  return {
    source: "backend_capture",
    path: null,
    drills: normalized.drills,
    failures: normalized.failures,
  };
}

async function runPreflight() {
  const executedAt = new Date().toISOString();
  const currentCommitSha = getCommitSha();
  const apiUrl = (process.env.VERAMI_API_URL || DEFAULT_API_URL).replace(/\/+$/, "");
  const webUrl = (process.env.VERAMI_WEB_URL || DEFAULT_WEB_URL).replace(/\/+$/, "");
  const environmentLabel = (process.env.RELEASE_SIGNOFF_ENV_LABEL || "").trim();
  const environmentTag = (process.env.RELEASE_SIGNOFF_ENV_TAG || environmentLabel || "unknown").trim();
  const expectedLaunchMode = (process.env.RELEASE_SIGNOFF_EXPECTED_LAUNCH_MODE || "").trim();
  const adminToken = (process.env.RELEASE_SIGNOFF_ADMIN_TOKEN || "").trim();
  const attestationFilePath = process.env.RELEASE_SIGNOFF_ATTESTATION_FILE || "";
  const drillFilePath = process.env.RELEASE_SIGNOFF_DRILL_EVIDENCE_FILE || "";
  const failures = [];
  const warnings = [];
  const requiredEnvironment = [
    "VERAMI_API_URL",
    "VERAMI_WEB_URL",
    "RELEASE_SIGNOFF_ADMIN_TOKEN",
    "RELEASE_SIGNOFF_ENV_LABEL",
    "RELEASE_SIGNOFF_ENV_TAG",
    "RELEASE_SIGNOFF_EXPECTED_LAUNCH_MODE",
    "RELEASE_SIGNOFF_CONFIRM_LIVE",
    "RELEASE_SIGNOFF_CONFIRM_NON_PRODUCTION_DATABASE",
    "DATABASE_URL",
  ];

  if (!environmentLabel) {
    failures.push("RELEASE_SIGNOFF_ENV_LABEL is required.");
  }
  if (!environmentTag) {
    failures.push("RELEASE_SIGNOFF_ENV_TAG is required.");
  }
  if (!expectedLaunchMode) {
    failures.push("RELEASE_SIGNOFF_EXPECTED_LAUNCH_MODE is required.");
  }
  if (!adminToken) {
    failures.push("RELEASE_SIGNOFF_ADMIN_TOKEN is required.");
  }

  const toolchain = getToolchainStatus();
  const worktree = getWorktreeStatus();
  const repoProof = validateRepoProof(currentCommitSha);
  failures.push(...toolchain.failures);
  failures.push(...worktree.failures);
  failures.push(...repoProof.failures);
  warnings.push(...toolchain.warnings);

  const safeLiveTestingConfirmed = process.env.RELEASE_SIGNOFF_CONFIRM_LIVE === ACK_LIVE;
  const safeDatabaseConfirmed = process.env.RELEASE_SIGNOFF_CONFIRM_NON_PRODUCTION_DATABASE === ACK_DB;

  if (!safeLiveTestingConfirmed) {
    failures.push(`RELEASE_SIGNOFF_CONFIRM_LIVE must equal "${ACK_LIVE}" before live signoff can run.`);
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
  let pilotHealth = null;
  let latestHealthCapture = null;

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
    pilotHealth = await fetchJson(`${apiUrl}/api/admin/pilot/health`, {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
    });
    if (!pilotHealth.response.ok) {
      failures.push(`Protected pilot health check failed (${pilotHealth.response.status}) at ${apiUrl}/api/admin/pilot/health.`);
    } else if (!pilotHealth.body?.item?.operations?.worker || !pilotHealth.body?.item?.operations?.cron) {
      failures.push("Protected pilot health response is missing worker / cron evidence.");
    }
  } catch (error) {
    failures.push(`Protected pilot health check failed: ${error instanceof Error ? error.message : String(error)}`);
  }

  try {
    latestHealthCapture = await fetchOptionalEvidence(`${apiUrl}/api/admin/release/health/latest`, adminToken);
  } catch (error) {
    warnings.push(error instanceof Error ? error.message : String(error));
  }

  const defaults = {
    environmentLabel,
    environmentTag,
    recordedAt: executedAt,
  };

  let attestationEvidence = {
    source: "backend_capture",
    path: null,
    item: null,
    failures: [],
  };
  let drillEvidence = {
    source: "backend_capture",
    path: null,
    drills: [],
    failures: [],
  };

  try {
    attestationEvidence = await resolveAttestationEvidence({
      apiUrl,
      adminToken,
      attestationFilePath,
      defaults,
    });
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error));
  }

  try {
    drillEvidence = await resolveDrillEvidence({
      apiUrl,
      adminToken,
      drillFilePath,
      defaults,
    });
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error));
  }

  failures.push(...attestationEvidence.failures, ...drillEvidence.failures);

  const regionKey =
    readString(process.env.RELEASE_SIGNOFF_REGION_KEY) ??
    readString(pilotHealth?.body?.item?.region?.regionKey) ??
    "unknown";

  if (process.env.DATABASE_URL && !/localhost|127\.0\.0\.1|test|qa|stage|staging|dev|nonprod|sandbox/i.test(process.env.DATABASE_URL)) {
    warnings.push(
      "DATABASE_URL does not look obviously non-production. The explicit non-production confirmation is therefore required.",
    );
  }

  return {
    ok: failures.length === 0,
    executedAt,
    commitSha: currentCommitSha,
    apiUrl,
    webUrl,
    environmentLabel,
    environmentTag,
    expectedLaunchMode,
    regionKey,
    requiredEnvironment,
    warnings,
    failures,
    safeLiveTestingConfirmed,
    safeDatabaseConfirmed,
    toolchain: {
      requiredNode: toolchain.requiredNode,
      requiredNpm: toolchain.requiredNpm,
      actualNode: toolchain.actualNode,
      actualNpm: toolchain.actualNpm,
    },
    worktree: {
      clean: worktree.clean,
      dirtyPaths: worktree.dirtyPaths,
      allowedDirtyPaths: worktree.allowedDirtyPaths,
      unauthorizedDirtyPaths: worktree.unauthorizedDirtyPaths,
    },
    repoProof: repoProof.record
      ? {
          command: repoProof.record.command ?? "npm run release:repo-proof",
          artifactPath: repoProof.artifactPath,
          commitSha: repoProof.record.commitSha ?? null,
          recordedAt: repoProof.record.recordedAt ?? null,
          passed: Boolean(repoProof.record.passed),
          commands: Array.isArray(repoProof.record.commands) ? repoProof.record.commands : [],
        }
      : {
          command: "npm run release:repo-proof",
          artifactPath: repoProof.artifactPath,
          commitSha: null,
          recordedAt: null,
          passed: false,
          commands: [],
        },
    attestationSource: attestationEvidence.source,
    attestationFile: attestationEvidence.path,
    drillSource: drillEvidence.source,
    drillEvidenceFile: drillEvidence.path,
    attestationCapture: attestationEvidence.item,
    drills: drillEvidence.drills,
    requiredDrillKeys: REQUIRED_DRILL_KEYS,
    optionalDrillKeys: OPTIONAL_DRILL_KEYS,
    pilotHealth: pilotHealth?.body ?? null,
    latestHealthCapture,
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
      console.log(` - regionKey=${result.regionKey}`);
      console.log(` - toolchain=node ${result.toolchain.actualNode} npm ${result.toolchain.actualNpm}`);
      console.log(` - attestationSource=${result.attestationSource}`);
      console.log(` - drillSource=${result.drillSource}`);
      if (result.attestationFile) {
        console.log(` - attestationFile=${result.attestationFile}`);
      }
      if (result.drillEvidenceFile) {
        console.log(` - drillEvidenceFile=${result.drillEvidenceFile}`);
      }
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
