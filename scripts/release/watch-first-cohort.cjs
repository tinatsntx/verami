#!/usr/bin/env node

const DEFAULT_API_URL = "https://duet-concierge.onrender.com";
const { getReleasePaths, writeJsonFile } = require("./shared.cjs");

function parseArgs(argv) {
  return {
    json: argv.includes("--json"),
  };
}

function readString(value) {
  return typeof value === "string" && value.trim().length ? value.trim() : null;
}

async function getJson(url, token) {
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
    },
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `GET ${url} failed (${response.status})`);
  }
  return await response.json();
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const apiUrl = (process.env.VERAMI_API_URL || DEFAULT_API_URL).replace(/\/+$/, "");
  const adminToken = readString(process.env.RELEASE_SIGNOFF_ADMIN_TOKEN);

  if (!adminToken) {
    throw new Error("RELEASE_SIGNOFF_ADMIN_TOKEN is required.");
  }

  const [evidenceResponse, healthResponse] = await Promise.all([
    getJson(`${apiUrl}/api/admin/release/evidence`, adminToken),
    getJson(`${apiUrl}/api/admin/pilot/health`, adminToken),
  ]);

  const evidence = evidenceResponse.item;
  const health = healthResponse.item;
  const payload = {
    generatedAt: new Date().toISOString(),
    environment: evidence?.latestSignoff?.environmentLabel || "unknown",
    authoritativeOutcome: evidence?.latestSignoff?.authoritativeOutcome || "unknown",
    dryRun: Boolean(evidence?.latestSignoff?.releaseMetadata?.dryRun),
    recommendation: health?.readiness?.recommendation || "unknown",
    activationGateAllowed: Boolean(evidence?.activationGate?.allowed),
    activationBlockers: evidence?.activationGate?.blockers || [],
    watchWindow: health?.watchMode?.currentWindow || "unknown",
    freezeRecommended: Boolean(health?.watchMode?.freezeRecommended),
    abortThresholds: health?.watchMode?.abortThresholds || [],
    latestActivationAt: evidence?.latestActivation?.recordedAt || null,
    latestFreezeAt: evidence?.latestFreeze?.recordedAt || null,
    latestHealthCaptureAt: evidence?.latestHealthCapture?.capturedAt || null,
    latestSignoffAt: evidence?.latestSignoff?.recordedAt || null,
  };
  const { watchOutputFile } = getReleasePaths();
  writeJsonFile(watchOutputFile, payload);

  if (args.json) {
    console.log(JSON.stringify(payload));
    return;
  }

  console.log("[release-watch] First cohort watch");
  console.log(` - artifact=${watchOutputFile}`);
  console.log(` - environment=${payload.environment}`);
  console.log(` - authoritativeOutcome=${payload.authoritativeOutcome}`);
  console.log(` - dryRun=${payload.dryRun}`);
  console.log(` - recommendation=${payload.recommendation}`);
  console.log(` - activationGateAllowed=${payload.activationGateAllowed}`);
  console.log(` - watchWindow=${payload.watchWindow}`);
  console.log(` - freezeRecommended=${payload.freezeRecommended}`);
  console.log(` - latestSignoffAt=${payload.latestSignoffAt || "none"}`);
  console.log(` - latestHealthCaptureAt=${payload.latestHealthCaptureAt || "none"}`);
  console.log(` - latestActivationAt=${payload.latestActivationAt || "none"}`);
  console.log(` - latestFreezeAt=${payload.latestFreezeAt || "none"}`);
  for (const blocker of payload.activationBlockers) {
    console.log(` - blocker: ${blocker}`);
  }
  for (const trigger of payload.abortThresholds) {
    console.log(` - ${trigger.title}: ${trigger.status} (${trigger.summary})`);
  }
}

main().catch((error) => {
  console.error("[release-watch] FAIL");
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
