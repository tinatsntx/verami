#!/usr/bin/env node

const DEFAULT_API_URL = "https://duet-concierge.onrender.com";
const ACK = "activate_first_cohort";

function readString(value) {
  return typeof value === "string" && value.trim().length ? value.trim() : null;
}

async function main() {
  const apiUrl = (process.env.VERAMI_API_URL || DEFAULT_API_URL).replace(/\/+$/, "");
  const adminToken = readString(process.env.RELEASE_SIGNOFF_ADMIN_TOKEN);
  const regionKey = readString(process.env.RELEASE_SIGNOFF_REGION_KEY) || "texas";
  const confirmationAck = readString(process.env.RELEASE_ACTIVATE_CONFIRM);
  const reason = readString(process.env.RELEASE_ACTIVATE_REASON) || "Activated from release:activate:first-cohort";
  const confirmationText = `ACTIVATE FIRST COHORT ${regionKey.toUpperCase()}`;

  if (!adminToken) {
    throw new Error("RELEASE_SIGNOFF_ADMIN_TOKEN is required.");
  }
  if (confirmationAck !== ACK) {
    throw new Error(`Set RELEASE_ACTIVATE_CONFIRM=${ACK} before activating the first cohort.`);
  }

  const evidenceResponse = await fetch(`${apiUrl}/api/admin/release/evidence`, {
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
  });
  const evidenceRaw = await evidenceResponse.text();
  const evidence = evidenceRaw ? JSON.parse(evidenceRaw) : {};
  const launchPosture = evidence.item?.launchPosture;
  const latestSignoff = evidence.item?.latestSignoff;
  if (!evidenceResponse.ok) {
    throw new Error(evidenceRaw || `Could not read release evidence (${evidenceResponse.status}).`);
  }
  if (launchPosture?.status !== "pilot_go" || latestSignoff?.authoritativeOutcome !== "pilot_go") {
    throw new Error("First cohort activation requires a persisted pilot_go managed-runner decision.");
  }
  if (latestSignoff?.releaseMetadata?.dryRun) {
    throw new Error("First cohort activation is blocked for dry-run evidence.");
  }

  const response = await fetch(`${apiUrl}/api/admin/pilot/${regionKey}/activate-first-cohort`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      confirmationText,
      reason,
    }),
  });

  const raw = await response.text();
  const body = raw ? JSON.parse(raw) : {};

  if (!response.ok) {
    const blockers = Array.isArray(body.blockers) ? body.blockers.join(" ") : raw;
    throw new Error(blockers || `Activation failed (${response.status}).`);
  }

  console.log(`[release-activate] region=${regionKey}`);
  console.log(`[release-activate] effectiveMode=${body.item?.effectiveMode || "unknown"}`);
  console.log(`[release-activate] event=${body.event?.eventType || "activation"}`);
}

main().catch((error) => {
  console.error("[release-activate] FAIL");
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
