#!/usr/bin/env node

const {
  ACK_DB,
  ACK_LIVE,
  DEFAULT_API_URL,
  DEFAULT_REQUIRED_DRILL_MAX_AGE_HOURS,
  DEFAULT_SIGNOFF_MAX_AGE_HOURS,
  DEFAULT_WEB_URL,
  OPTIONAL_DRILL_KEYS,
  REQUIRED_DRILL_KEYS,
  REQUIRED_ENVIRONMENT,
  normalizeAttestationCapture,
  normalizeUrl,
  readJsonFile,
  validateAttestationCapture,
  validateBaseUrl,
  validateDrillEvidence,
  validateSafeDatabaseUrl,
} = require("./contract.cjs");
const { runAdminAuthCheck } = require("./admin-auth-check.cjs");
const {
  getCommitSha,
  getReleasePaths,
  getToolchainStatus,
  getWorktreeStatus,
  loadRepoProofRecord,
  readString,
  writeJsonFile,
} = require("./shared.cjs");

const REQUEST_TIMEOUT_MS = Number.parseInt(process.env.RELEASE_PREFLIGHT_TIMEOUT_MS ?? "15000", 10);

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

function summarizeFailures(failures) {
  return failures.length ? failures.join(" ") : "ok";
}

function validateRepoProof(currentCommitSha) {
  const { artifactPath, record } = loadRepoProofRecord();
  const relativeArtifactPath = artifactPath.replace(/\\/g, "/");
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

async function fetchProtectedItem(url, adminToken) {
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
    const normalized = normalizeAttestationCapture(file.data, input.defaults);
    const validation = validateAttestationCapture(normalized, input.expectations);
    return {
      source: "file",
      path: file.absolutePath,
      item: normalized,
      failures: validation.failures,
      warnings: validation.warnings,
    };
  }

  const item = await fetchProtectedItem(`${input.apiUrl}/api/admin/release/attestation/latest`, input.adminToken);
  if (!item) {
    return {
      source: "backend_capture",
      path: null,
      item: null,
      failures: ["No captured attestation exists in /api/admin/release/attestation/latest."],
      warnings: [],
    };
  }

  const normalized = normalizeAttestationCapture(item, input.defaults);
  const validation = validateAttestationCapture(normalized, input.expectations);
  return {
    source: "backend_capture",
    path: null,
    item: normalized,
    failures: validation.failures,
    warnings: validation.warnings,
  };
}

async function resolveDrillEvidence(input) {
  if (input.drillFilePath) {
    const file = readJsonFile(input.drillFilePath, "RELEASE_SIGNOFF_DRILL_EVIDENCE_FILE");
    const validation = validateDrillEvidence(file.data, input.expectations);
    return {
      source: "file",
      path: file.absolutePath,
      drills: validation.normalized.items,
      failures: validation.failures,
      warnings: validation.warnings,
    };
  }

  const item = await fetchProtectedItem(`${input.apiUrl}/api/admin/release/drills`, input.adminToken);
  if (!item) {
    return {
      source: "backend_capture",
      path: null,
      drills: [],
      failures: ["No captured drill evidence exists in /api/admin/release/drills."],
      warnings: [],
    };
  }
  const validation = validateDrillEvidence(item, input.expectations);
  return {
    source: "backend_capture",
    path: null,
    drills: validation.normalized.items,
    failures: validation.failures,
    warnings: validation.warnings,
  };
}

async function runPreflight() {
  const executedAt = new Date().toISOString();
  const currentCommitSha = getCommitSha();
  const dryRun = /^(1|true|yes)$/i.test(String(process.env.RELEASE_SIGNOFF_DRY_RUN ?? "").trim());
  const requestedReleaseSha = readString(process.env.RELEASE_SIGNOFF_REQUESTED_SHA);
  const apiUrl = normalizeUrl(process.env.VERAMI_API_URL || DEFAULT_API_URL);
  const webUrl = normalizeUrl(process.env.VERAMI_WEB_URL || DEFAULT_WEB_URL);
  const environmentLabel = readString(process.env.RELEASE_SIGNOFF_ENV_LABEL);
  const environmentTag = readString(process.env.RELEASE_SIGNOFF_ENV_TAG) ?? environmentLabel ?? "unknown";
  const expectedLaunchMode = readString(process.env.RELEASE_SIGNOFF_EXPECTED_LAUNCH_MODE);
  const adminToken = readString(process.env.RELEASE_SIGNOFF_ADMIN_TOKEN);
  const attestationFilePath = readString(process.env.RELEASE_SIGNOFF_ATTESTATION_FILE);
  const drillFilePath = readString(process.env.RELEASE_SIGNOFF_DRILL_EVIDENCE_FILE);
  const failures = [];
  const warnings = [];

  validateBaseUrl("VERAMI_API_URL", apiUrl, failures);
  validateBaseUrl("VERAMI_WEB_URL", webUrl, failures);
  validateSafeDatabaseUrl(process.env.DATABASE_URL, failures, warnings);

  for (const variableName of REQUIRED_ENVIRONMENT) {
    if (!readString(process.env[variableName])) {
      failures.push(`${variableName} is required.`);
    }
  }
  if (process.env.RELEASE_SIGNOFF_CONFIRM_LIVE !== ACK_LIVE) {
    failures.push(`RELEASE_SIGNOFF_CONFIRM_LIVE must equal "${ACK_LIVE}" before live signoff can run.`);
  }
  if (process.env.RELEASE_SIGNOFF_CONFIRM_NON_PRODUCTION_DATABASE !== ACK_DB) {
    failures.push(
      `RELEASE_SIGNOFF_CONFIRM_NON_PRODUCTION_DATABASE must equal "${ACK_DB}" before DB-backed live checks can run.`,
    );
  }
  if (!process.env.DATABASE_URL) {
    failures.push("DATABASE_URL is required for DB-backed live verification.");
  }
  if (!requestedReleaseSha) {
    failures.push("RELEASE_SIGNOFF_REQUESTED_SHA is required.");
  } else if (requestedReleaseSha !== currentCommitSha) {
    failures.push(`Requested release SHA ${requestedReleaseSha} does not match current HEAD ${currentCommitSha}.`);
  }
  if (!dryRun && attestationFilePath) {
    failures.push("Live signoff cannot use file-backed attestation evidence.");
  }
  if (!dryRun && drillFilePath) {
    failures.push("Live signoff cannot use file-backed drill evidence.");
  }
  if (dryRun && !attestationFilePath) {
    warnings.push("Dry-run is not using file-backed attestation input.");
  }
  if (dryRun && !drillFilePath) {
    warnings.push("Dry-run is not using file-backed drill input.");
  }

  const toolchain = getToolchainStatus();
  const worktree = getWorktreeStatus();
  const repoProof = validateRepoProof(currentCommitSha);
  failures.push(...toolchain.failures, ...worktree.failures, ...repoProof.failures);
  warnings.push(...toolchain.warnings);

  let apiHealth = null;
  let webHealth = null;
  let pilotHealth = null;
  let latestHealthCapture = null;
  let adminAuth = {
    ok: false,
    failures: ["Admin auth check was skipped."],
    warnings: [],
    checklist: [],
    endpoints: [],
  };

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

  if (apiUrl && adminToken) {
    adminAuth = await runAdminAuthCheck({ apiUrl, adminToken });
    failures.push(...adminAuth.failures);
    warnings.push(...adminAuth.warnings);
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
    latestHealthCapture = await fetchProtectedItem(`${apiUrl}/api/admin/release/health/latest`, adminToken);
  } catch (error) {
    warnings.push(error instanceof Error ? error.message : String(error));
  }

  const defaults = {
    environmentLabel,
    environmentTag,
    commitSha: currentCommitSha,
    apiUrl,
    webUrl,
    expectedLaunchMode,
    recordedAt: executedAt,
  };
  const expectations = {
    environmentLabel,
    environmentTag,
    commitSha: currentCommitSha,
    apiUrl,
    webUrl,
    expectedLaunchMode,
    nowIso: executedAt,
    maxAgeHours: DEFAULT_SIGNOFF_MAX_AGE_HOURS,
  };

  let attestationEvidence = {
    source: "backend_capture",
    path: null,
    item: null,
    failures: [],
    warnings: [],
  };
  let drillEvidence = {
    source: "backend_capture",
    path: null,
    drills: [],
    failures: [],
    warnings: [],
  };

  try {
    attestationEvidence = await resolveAttestationEvidence({
      apiUrl,
      adminToken,
      attestationFilePath,
      defaults,
      expectations,
    });
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error));
  }

  try {
    drillEvidence = await resolveDrillEvidence({
      apiUrl,
      adminToken,
      drillFilePath,
      expectations: {
        ...expectations,
        maxAgeHours: DEFAULT_REQUIRED_DRILL_MAX_AGE_HOURS,
      },
    });
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error));
  }

  failures.push(...attestationEvidence.failures, ...drillEvidence.failures);
  warnings.push(...attestationEvidence.warnings, ...drillEvidence.warnings);

  if (latestHealthCapture?.backendHealth?.commitSha && latestHealthCapture.backendHealth.commitSha !== currentCommitSha) {
    warnings.push(
      `Latest protected health capture commit SHA ${latestHealthCapture.backendHealth.commitSha} does not match ${currentCommitSha}.`,
    );
  }

  const regionKey =
    readString(process.env.RELEASE_SIGNOFF_REGION_KEY) ??
    readString(pilotHealth?.body?.item?.region?.regionKey) ??
    "unknown";

  return {
    ok: failures.length === 0,
    executedAt,
    commitSha: currentCommitSha,
    requestedReleaseSha,
    runMode: dryRun ? "dry_run" : "live",
    dryRun,
    apiUrl,
    webUrl,
    environmentLabel,
    environmentTag,
    expectedLaunchMode,
    regionKey,
    requiredEnvironment: REQUIRED_ENVIRONMENT,
    warnings,
    failures,
    safeLiveTestingConfirmed: process.env.RELEASE_SIGNOFF_CONFIRM_LIVE === ACK_LIVE,
    safeDatabaseConfirmed: process.env.RELEASE_SIGNOFF_CONFIRM_NON_PRODUCTION_DATABASE === ACK_DB,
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
    adminAuth,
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
    const { preflightOutputFile } = getReleasePaths();
    writeJsonFile(preflightOutputFile, result);
    if (args.json) {
      console.log(JSON.stringify(result));
    } else {
      console.log(`[release-preflight] ${result.ok ? "PASS" : "FAIL"}`);
      console.log(` - artifact=${preflightOutputFile}`);
      console.log(` - runMode=${result.runMode}`);
      console.log(` - requestedReleaseSha=${result.requestedReleaseSha || "n/a"}`);
      console.log(` - environment=${result.environmentLabel}`);
      console.log(` - expectedLaunchMode=${result.expectedLaunchMode}`);
      console.log(` - regionKey=${result.regionKey}`);
      console.log(` - toolchain=node ${result.toolchain.actualNode} npm ${result.toolchain.actualNpm}`);
      console.log(` - attestationSource=${result.attestationSource}`);
      console.log(` - drillSource=${result.drillSource}`);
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
