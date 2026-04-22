#!/usr/bin/env node

const path = require("node:path");

const {
  ACK_DB,
  ACK_LIVE,
  DEFAULT_API_URL,
  DEFAULT_WEB_URL,
  REQUIRED_ENVIRONMENT,
  buildChecklist,
  normalizeUrl,
  validateBaseUrl,
  validateSafeDatabaseUrl,
} = require("./contract.cjs");
const { runAdminAuthCheck } = require("./admin-auth-check.cjs");
const {
  getReleasePaths,
  getToolchainStatus,
  readString,
  writeJsonFile,
} = require("./shared.cjs");

function parseArgs(argv) {
  return {
    json: argv.includes("--json"),
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const failures = [];
  const warnings = [];
  const toolchain = getToolchainStatus();
  const dryRun = /^(1|true|yes)$/i.test(String(process.env.RELEASE_SIGNOFF_DRY_RUN ?? "").trim());
  const requestedReleaseSha = readString(process.env.RELEASE_SIGNOFF_REQUESTED_SHA);
  const apiUrl = normalizeUrl(process.env.VERAMI_API_URL || DEFAULT_API_URL);
  const webUrl = normalizeUrl(process.env.VERAMI_WEB_URL || DEFAULT_WEB_URL);
  const envLabel = readString(process.env.RELEASE_SIGNOFF_ENV_LABEL);
  const envTag = readString(process.env.RELEASE_SIGNOFF_ENV_TAG);
  const expectedLaunchMode = readString(process.env.RELEASE_SIGNOFF_EXPECTED_LAUNCH_MODE);
  const confirmationLive = process.env.RELEASE_SIGNOFF_CONFIRM_LIVE === ACK_LIVE;
  const confirmationDb = process.env.RELEASE_SIGNOFF_CONFIRM_NON_PRODUCTION_DATABASE === ACK_DB;
  const attestationFile = readString(process.env.RELEASE_SIGNOFF_ATTESTATION_FILE);
  const drillsFile = readString(process.env.RELEASE_SIGNOFF_DRILL_EVIDENCE_FILE);

  failures.push(...toolchain.failures);
  warnings.push(...toolchain.warnings);
  validateBaseUrl("VERAMI_API_URL", apiUrl, failures);
  validateBaseUrl("VERAMI_WEB_URL", webUrl, failures);
  validateSafeDatabaseUrl(process.env.DATABASE_URL, failures, warnings);

  for (const variableName of REQUIRED_ENVIRONMENT) {
    if (!readString(process.env[variableName])) {
      failures.push(`${variableName} is required.`);
    }
  }
  if (!envLabel) {
    failures.push("RELEASE_SIGNOFF_ENV_LABEL is required.");
  }
  if (!envTag) {
    failures.push("RELEASE_SIGNOFF_ENV_TAG is required.");
  }
  if (!expectedLaunchMode) {
    failures.push("RELEASE_SIGNOFF_EXPECTED_LAUNCH_MODE is required.");
  }
  if (!confirmationLive) {
    failures.push(`RELEASE_SIGNOFF_CONFIRM_LIVE must equal "${ACK_LIVE}".`);
  }
  if (!confirmationDb) {
    failures.push(`RELEASE_SIGNOFF_CONFIRM_NON_PRODUCTION_DATABASE must equal "${ACK_DB}".`);
  }
  if (!requestedReleaseSha) {
    failures.push("RELEASE_SIGNOFF_REQUESTED_SHA is required.");
  }

  let adminAuth = {
    ok: false,
    failures: ["Admin auth check was skipped because the env contract is incomplete."],
    warnings: [],
    checklist: [],
    endpoints: [],
  };
  if (!failures.length) {
    adminAuth = await runAdminAuthCheck({ apiUrl });
    failures.push(...adminAuth.failures);
    warnings.push(...adminAuth.warnings);
  }

  const checklist = buildChecklist([
    {
      label: "Pinned Node/npm toolchain matches the release contract",
      ok: toolchain.failures.length === 0,
    },
    {
      label: "Managed runner recorded the intended release SHA",
      ok: Boolean(requestedReleaseSha),
    },
    {
      label: "Required release environment variables are present",
      ok: REQUIRED_ENVIRONMENT.every((name) => readString(process.env[name])),
    },
    {
      label: "Confirmation tokens match the protected live contract",
      ok: confirmationLive && confirmationDb,
    },
    {
      label: "VERAMI base URLs are HTTPS and not localhost",
      ok: failures.every(
        (failure) => !failure.startsWith("VERAMI_API_URL") && !failure.startsWith("VERAMI_WEB_URL"),
      ),
    },
    {
      label: "Admin token authenticated to the protected admin endpoints",
      ok: adminAuth.ok,
    },
    {
      label: "Attestation and drill evidence files are ready when using file-backed inputs",
      ok: (!attestationFile || fileExists(attestationFile)) && (!drillsFile || fileExists(drillsFile)),
    },
  ]);

  const payload = {
    ok: failures.length === 0,
    checkedAt: new Date().toISOString(),
    phase: "2.10",
    runMode: dryRun ? "dry_run" : "live",
    dryRun,
    requestedReleaseSha,
    toolchain: {
      requiredNode: toolchain.requiredNode,
      requiredNpm: toolchain.requiredNpm,
      actualNode: toolchain.actualNode,
      actualNpm: toolchain.actualNpm,
    },
    environment: {
      apiUrl,
      webUrl,
      environmentLabel: envLabel,
      environmentTag: envTag,
      expectedLaunchMode,
      attestationFile: normalizeFile(attestationFile),
      drillEvidenceFile: normalizeFile(drillsFile),
    },
    checklist,
    failures: unique(failures),
    warnings: unique(warnings),
    adminAuth,
  };

  const { doctorOutputFile } = getReleasePaths();
  writeJsonFile(doctorOutputFile, payload);

  if (args.json) {
    console.log(JSON.stringify(payload));
  } else {
    console.log(`[release-doctor] ${payload.ok ? "PASS" : "FAIL"}`);
    console.log(` - artifact=${doctorOutputFile}`);
    for (const line of payload.checklist) {
      console.log(` - ${line}`);
    }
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

function fileExists(filePath) {
  try {
    const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(process.cwd(), filePath);
    return require("node:fs").existsSync(absolutePath);
  } catch {
    return false;
  }
}

function normalizeFile(filePath) {
  if (!filePath) {
    return null;
  }
  return filePath.replace(/\\/g, "/");
}

function unique(values) {
  return [...new Set(values)];
}

main().catch((error) => {
  console.error("[release-doctor] FAIL");
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
