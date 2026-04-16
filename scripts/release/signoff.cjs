#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const cwd = process.cwd();
const phaseDate = new Date().toISOString().slice(0, 10);
const markdownOutputFile =
  process.env.RELEASE_SIGNOFF_OUTPUT ||
  path.join(cwd, "docs", "release-signoff", `${phaseDate}-phase-2-7.md`);
const jsonOutputFile =
  process.env.RELEASE_SIGNOFF_JSON_OUTPUT ||
  path.join(cwd, "docs", "release-signoff", `${phaseDate}-phase-2-7.json`);

const commandSpecs = [
  "npm run lint",
  "npm run typecheck",
  "npm run test",
  "npm run build",
  "npm run test:e2e",
  "npm run release:live:required",
  "npm run release:smoke:live",
  "npm run release:smoke:live-ui",
];

const manualCheckDefinitions = {
  memberLoginLaunchGate: "Member login + launch gate",
  inviteWaitlistPath: "Invite and waitlist path",
  verificationStatusSurface: "Verification status surface",
  privacyExport: "Privacy export surface",
  privacyDeletion: "Privacy deletion surface",
  reportToModerationCase: "Report submission -> moderation case creation",
  adminOpsVisibility: "Admin ops visibility",
  workerCronHealthVisibility: "Worker / cron health visibility",
  launchModeAuditTrail: "Launch mode visibility and audit trail",
};

const drillDefinitions = {
  verification_vendor_outage: "Verification vendor outage",
  report_spike: "Report spike",
  waitlist_only_mode: "Waitlist-only mode",
  worker_cron_stopped: "Worker / cron stopped",
  mistaken_invite_flood: "Mistaken invite flood",
  purge_backlog: "Purge backlog",
};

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
    required: true,
  };
}

function runPreflight() {
  const result = spawnSync(process.execPath, [path.join("scripts", "release", "preflight.cjs"), "--json"], {
    cwd,
    encoding: "utf8",
    maxBuffer: 1024 * 1024 * 20,
    env: process.env,
  });

  const raw = result.stdout || result.stderr || "";
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Preflight returned non-JSON output.\n${raw}`);
  }

  if (result.status !== 0 || !parsed.ok) {
    throw new Error(`Preflight failed. ${(parsed.failures || []).join(" ")}`);
  }

  return parsed;
}

function listRequiredCommandFailures(commands) {
  return commands
    .filter((command) => command.required && command.status !== "passed")
    .map((command) => `Required command did not pass: ${command.name}.`);
}

function listManualFailures(manualChecks) {
  return Object.keys(manualCheckDefinitions)
    .filter((key) => manualChecks[key]?.status !== "passed")
    .map((key) => `${manualCheckDefinitions[key]} is not attested as passed.`);
}

function getRequiredDrillMaxAgeHours() {
  const parsed = Number.parseInt(process.env.RELEASE_REQUIRED_DRILL_MAX_AGE_HOURS ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 168;
}

function normalizeDrills(drills) {
  return Array.isArray(drills) ? drills : [];
}

function hoursBetween(a, b = new Date().toISOString()) {
  const start = new Date(a);
  const end = new Date(b);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return null;
  }
  return Number(((end.getTime() - start.getTime()) / (60 * 60 * 1000)).toFixed(2));
}

function summarizeDrills(drills, nowIso) {
  const latestByKey = new Map();
  const sorted = [...normalizeDrills(drills)].sort(
    (a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime(),
  );

  for (const drill of sorted) {
    if (!latestByKey.has(drill.drillKey)) {
      latestByKey.set(drill.drillKey, drill);
    }
  }

  const items = Object.keys(drillDefinitions)
    .map((key) => latestByKey.get(key))
    .filter(Boolean);
  const missing = Object.keys(drillDefinitions).filter((key) => latestByKey.get(key)?.status !== "completed");
  const maxAgeHours = getRequiredDrillMaxAgeHours();
  const stale = items
    .filter((item) => item.status === "completed")
    .filter((item) => {
      const age = hoursBetween(item.completedAt || item.recordedAt, nowIso);
      return age != null && age > maxAgeHours;
    })
    .map((item) => item.drillKey);

  return {
    totalRequired: Object.keys(drillDefinitions).length,
    completed: items.filter((item) => item.status === "completed").length,
    failed: items.filter((item) => item.status === "failed").length,
    missing,
    stale,
    items,
  };
}

function buildWorkerHealth(healthCapture) {
  return {
    status: healthCapture.protectedHealth.worker.status,
    notes: healthCapture.protectedHealth.worker.notes,
    lastHeartbeatAt: healthCapture.protectedHealth.worker.lastHeartbeatAt,
    lastProcessedJobAt: healthCapture.protectedHealth.worker.lastProcessedJobAt,
    backlogCount: healthCapture.protectedHealth.worker.backlogCount,
    failedCount: healthCapture.protectedHealth.worker.failedCount,
  };
}

function buildCronHealth(healthCapture) {
  const tasks = Array.isArray(healthCapture.protectedHealth.cron.tasks)
    ? healthCapture.protectedHealth.cron.tasks
    : [];

  return {
    status: healthCapture.protectedHealth.cron.status,
    notes: healthCapture.protectedHealth.cron.notes,
    staleTaskCount: tasks.filter((task) => task.status !== "green").length,
    taskCount: tasks.length,
  };
}

async function postJson(url, token, payload) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `POST ${url} failed (${response.status})`);
  }
  return await response.json();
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

async function persistAttestation(apiUrl, token, preflight) {
  if (!preflight.attestationCapture) {
    return {
      persisted: false,
      source: preflight.attestationSource,
      item: null,
      reason: "Preflight did not return an attestation payload.",
    };
  }

  if (preflight.attestationSource === "backend_capture") {
    return {
      persisted: true,
      source: "backend_capture",
      item: preflight.attestationCapture,
      reason: null,
    };
  }

  try {
    const response = await postJson(`${apiUrl}/api/admin/release/attestation`, token, preflight.attestationCapture);
    return {
      persisted: true,
      source: "file",
      item: response.item,
      reason: null,
    };
  } catch (error) {
    return {
      persisted: false,
      source: "file",
      item: preflight.attestationCapture,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

async function persistDrills(apiUrl, token, preflight) {
  if (preflight.drillSource === "backend_capture") {
    return {
      persisted: true,
      source: "backend_capture",
      failures: [],
      items: normalizeDrills(preflight.drills),
    };
  }

  const failures = [];
  for (const drill of normalizeDrills(preflight.drills)) {
    try {
      await postJson(`${apiUrl}/api/admin/release/drills`, token, drill);
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }

  return {
    persisted: failures.length === 0,
    source: "file",
    failures,
    items: normalizeDrills(preflight.drills),
  };
}

async function captureProtectedHealth(apiUrl, token, preflight, recordedAt) {
  const response = await postJson(`${apiUrl}/api/admin/release/health/capture`, token, {
    environmentLabel: preflight.environmentLabel,
    environmentTag: preflight.environmentTag,
    regionKey: preflight.regionKey,
    capturedAt: recordedAt,
    notes: "Captured by release:signoff:live before final recommendation.",
  });
  return response.item;
}

async function persistSignoff(apiUrl, token, payload) {
  try {
    const response = await postJson(`${apiUrl}/api/admin/release/signoff`, token, payload);
    return { persisted: true, reason: null, item: response.item };
  } catch (error) {
    return {
      persisted: false,
      reason: error instanceof Error ? error.message : String(error),
      item: null,
    };
  }
}

function buildRecommendation(input) {
  const blockers = [
    ...listRequiredCommandFailures(input.commands),
    ...listManualFailures(input.manualChecks),
  ];
  const warnings = [];

  if (!input.attestation.correctUrlsConfirmed) {
    blockers.push("Attestation does not confirm the correct URLs were used.");
  }
  if (!input.attestation.correctLaunchModeConfirmed) {
    blockers.push("Attestation does not confirm the intended launch mode.");
  }
  if (!input.attestation.goNoGoCriteriaAcknowledged) {
    blockers.push("Attestation does not acknowledge the go / no-go criteria.");
  }
  if (input.liveEvidence.attestationSource !== "backend_capture") {
    blockers.push("Attestation was provided from a file instead of a backend-captured record.");
  }
  if (input.liveEvidence.drillSource !== "backend_capture") {
    blockers.push("Drill evidence was provided from a file instead of backend-captured records.");
  }
  if (input.workerHealth.status === "red") {
    blockers.push("Protected worker health is red.");
  } else if (input.workerHealth.status === "yellow") {
    warnings.push("Protected worker health is yellow.");
  }
  if (input.cronHealth.status === "red") {
    blockers.push("Protected cron health is red.");
  } else if (input.cronHealth.status === "yellow") {
    warnings.push("Protected cron health is yellow.");
  }
  if (input.protectedHealth.readinessStatus === "red") {
    blockers.push("Protected readiness snapshot is red.");
  } else if (input.protectedHealth.readinessStatus === "yellow") {
    warnings.push("Protected readiness snapshot is yellow.");
  }
  if (input.healthCapture.pilotReadiness.recommendation !== "pilot_go") {
    blockers.push("Protected live health capture does not recommend go.");
  }
  if (input.healthCapture.pilotReadiness.freezeRecommended) {
    blockers.push("Current watch thresholds recommend freeze instead of activation.");
  }
  if (input.drillSummary.missing.length) {
    blockers.push(
      `Required drills are missing completed evidence: ${input.drillSummary.missing
        .map((key) => drillDefinitions[key])
        .join(", ")}.`,
    );
  }
  if (input.drillSummary.stale.length) {
    blockers.push(
      `Required drills are outside the ${getRequiredDrillMaxAgeHours()}h recency window: ${input.drillSummary.stale
        .map((key) => drillDefinitions[key])
        .join(", ")}.`,
    );
  }
  if (input.drillSummary.failed > 0) {
    blockers.push("At least one required drill is marked failed.");
  }
  if (!input.attestationPersist.persisted) {
    blockers.push(`Attestation persistence failed: ${input.attestationPersist.reason}`);
  }
  if (!input.drillPersist.persisted) {
    blockers.push(`Drill persistence failed: ${input.drillPersist.failures.join(" ")}`);
  }
  if (!input.signoffPersist.persisted) {
    blockers.push(`Signoff persistence failed: ${input.signoffPersist.reason}`);
  }

  if (blockers.length) {
    return {
      recommendation: "no_go",
      blockers,
      warnings,
    };
  }
  if (warnings.length) {
    return {
      recommendation: "pilot_go_with_restrictions",
      blockers,
      warnings,
    };
  }
  return {
    recommendation: "pilot_go",
    blockers,
    warnings,
  };
}

function buildMarkdown(payload, evidenceBundle, decisions, persistence) {
  const commandLines = payload.commands.map((command) => `- ${command.name}: ${command.status}`).join("\n");
  const manualLines = Object.entries(payload.manualChecks)
    .map(([key, value]) => {
      const notes = value.notes ? ` (${value.notes})` : "";
      const evidence = value.evidenceLinks.length ? ` evidence: ${value.evidenceLinks.join(", ")}` : "";
      return `- ${manualCheckDefinitions[key]}: ${value.status}${notes}${evidence}`;
    })
    .join("\n");
  const drillLines = payload.requiredDrills.items
    .map(
      (item) =>
        `- ${drillDefinitions[item.drillKey]}: ${item.status} · operator ${item.operatorName} · completed ${item.completedAt || item.recordedAt} · ${item.evidenceLinks.join(", ") || "no evidence links"}`,
    )
    .join("\n");
  const cronTaskLines = payload.protectedHealth.cron.tasks
    .map(
      (task) =>
        `- ${task.label}: ${task.status} · last success ${task.lastSuccessAt || "n/a"} · backlog ${task.backlogCount} · errors ${task.errorCount}`,
    )
    .join("\n");

  return `# Release Sign-Off Record (${payload.recordedAt.slice(0, 10)})

## Phase

- Phase: 2.7 live go / no-go and first cohort watch
- Recommendation: ${payload.recommendation}
- Environment: ${payload.environmentLabel} (${payload.environmentTag})
- Region: ${payload.liveEvidence.healthCaptureEnvironmentTag || payload.preflight.environmentTag}

## Toolchain And Preflight

- Node.js required: ${payload.preflight.toolchain.requiredNode || "unknown"}
- Node.js actual: ${payload.preflight.toolchain.actualNode || "unknown"}
- npm required: ${payload.preflight.toolchain.requiredNpm || "unknown"}
- npm actual: ${payload.preflight.toolchain.actualNpm || "unknown"}
- Expected launch mode: ${payload.preflight.expectedLaunchMode}
- Safe live testing confirmed: ${payload.preflight.safeLiveTestingConfirmed ? "yes" : "no"}
- Safe non-production database confirmed: ${payload.preflight.safeDatabaseConfirmed ? "yes" : "no"}
- Required environment: ${payload.preflight.requiredEnvironment.join(", ")}
- Preflight warnings: ${payload.preflight.warnings.length ? payload.preflight.warnings.join(" ") : "none"}

## Attestation

- Operator: ${payload.attestation.operatorName}${payload.attestation.operatorRole ? ` (${payload.attestation.operatorRole})` : ""}
- Approver: ${payload.attestation.approverName}${payload.attestation.approverRole ? ` (${payload.attestation.approverRole})` : ""}
- Started: ${payload.attestation.startedAt}
- Ended: ${payload.attestation.endedAt}
- Correct URLs confirmed: ${payload.attestation.correctUrlsConfirmed ? "yes" : "no"}
- Correct launch mode confirmed: ${payload.attestation.correctLaunchModeConfirmed ? "yes" : "no"}
- Go / no-go acknowledged: ${payload.attestation.goNoGoCriteriaAcknowledged ? "yes" : "no"}
- Expected launch mode: ${payload.attestation.expectedLaunchMode}
- Observed launch mode: ${payload.attestation.observedLaunchMode || "n/a"}
- Notes: ${payload.attestation.notes || "n/a"}
- Evidence links: ${payload.attestation.evidenceLinks.join(", ") || "none"}
- Evidence source: ${payload.liveEvidence.attestationSource}
- Recorded at: ${payload.liveEvidence.attestationRecordedAt || "n/a"}

## Command Results

${commandLines}

## Manual Checks

${manualLines}

## Protected Health Capture

- Captured at: ${payload.liveEvidence.healthCaptureRecordedAt || "n/a"}
- Fresh until: ${payload.liveEvidence.healthCaptureFreshUntil || "n/a"}
- Readiness snapshot: ${payload.protectedHealth.readinessStatus} (${payload.protectedHealth.readinessRecommendation})
- Readiness reasons: ${payload.protectedHealth.readinessReasons.join(" ") || "none"}
- Worker: ${payload.workerHealth.status} · backlog ${payload.workerHealth.backlogCount} · failed ${payload.workerHealth.failedCount} · heartbeat ${payload.workerHealth.lastHeartbeatAt || "n/a"}
- Cron: ${payload.cronHealth.status} · stale tasks ${payload.cronHealth.staleTaskCount} / ${payload.cronHealth.taskCount}

${cronTaskLines || "- No cron tasks returned."}

## Drill Evidence

- Evidence source: ${payload.liveEvidence.drillSource}
- Completed: ${payload.requiredDrills.completed}/${payload.requiredDrills.totalRequired}
- Failed: ${payload.requiredDrills.failed}
- Missing: ${payload.requiredDrills.missing.map((key) => drillDefinitions[key]).join(", ") || "none"}
- Stale: ${payload.requiredDrills.stale.map((key) => drillDefinitions[key]).join(", ") || "none"}

${drillLines || "- No drill evidence recorded."}

## Backend Evidence Bundle

- JSON artifact: ${payload.liveEvidence.bundleJsonPath || "n/a"}
- Latest activation event: ${evidenceBundle?.latestActivation?.recordedAt || "none"}
- Latest freeze event: ${evidenceBundle?.latestFreeze?.recordedAt || "none"}
- Activation gate allowed: ${evidenceBundle?.activationGate?.allowed ? "yes" : "no"}
- Activation blockers: ${evidenceBundle?.activationGate?.blockers?.join(" ") || "none"}

## Persistence

- Attestation persisted: ${persistence.attestation.persisted ? "yes" : `no (${persistence.attestation.reason})`}
- Drills persisted: ${persistence.drills.persisted ? "yes" : `no (${persistence.drills.failures.join(" ")})`}
- Signoff persisted: ${persistence.signoff.persisted ? "yes" : `no (${persistence.signoff.reason})`}

## Summary

${payload.summary || "No summary provided."}

## Decision Inputs

- Blockers: ${decisions.blockers.join(" ") || "none"}
- Warnings: ${decisions.warnings.join(" ") || "none"}
`;
}

async function main() {
  const preflight = runPreflight();
  const apiUrl = preflight.apiUrl;
  const webUrl = preflight.webUrl;
  const adminToken = process.env.RELEASE_SIGNOFF_ADMIN_TOKEN;
  const recordedAt = new Date().toISOString();

  const commands = commandSpecs.map(runCommand);
  const attestationPersist = await persistAttestation(apiUrl, adminToken, preflight);
  const drillPersist = await persistDrills(apiUrl, adminToken, preflight);
  const healthCapture = await captureProtectedHealth(apiUrl, adminToken, preflight, recordedAt);
  const drillSummary = summarizeDrills(drillPersist.items, recordedAt);
  const attestationCapture = attestationPersist.item ?? preflight.attestationCapture;
  const attestation = attestationCapture?.attestation ?? {
    operatorName: "unknown",
    operatorRole: null,
    approverName: "unknown",
    approverRole: null,
    startedAt: recordedAt,
    endedAt: recordedAt,
    correctUrlsConfirmed: false,
    correctLaunchModeConfirmed: false,
    goNoGoCriteriaAcknowledged: false,
    expectedLaunchMode: preflight.expectedLaunchMode || "unknown",
    observedLaunchMode: null,
    notes: null,
    evidenceLinks: [],
  };
  const manualChecks = attestationCapture?.manualChecks ?? {};
  const bundleJsonRelativePath = path.relative(cwd, jsonOutputFile).replace(/\\/g, "/");
  const liveEvidence = {
    attestationSource: preflight.attestationSource,
    attestationRecordedAt: attestationCapture?.recordedAt || null,
    healthCaptureRecordedAt: healthCapture.capturedAt,
    healthCaptureFreshUntil: new Date(
      new Date(healthCapture.capturedAt).getTime() + healthCapture.freshnessWindowMinutes * 60 * 1000,
    ).toISOString(),
    healthCaptureActor: readString(process.env.RELEASE_SIGNOFF_HEALTH_CAPTURE_ACTOR),
    healthCaptureEnvironmentTag: healthCapture.environmentTag,
    drillSource: preflight.drillSource,
    requiredDrillMaxAgeHours: getRequiredDrillMaxAgeHours(),
    bundleJsonPath: bundleJsonRelativePath,
  };
  const payload = {
    schemaVersion: "phase_2_7",
    reviewer: process.env.RELEASE_SIGNOFF_REVIEWER || attestation.approverName || process.env.USERNAME || "unknown",
    environmentLabel: preflight.environmentLabel,
    environmentTag: preflight.environmentTag,
    commitSha: getCommitSha(),
    apiUrl,
    webUrl,
    migrationVersion:
      process.env.RELEASE_SIGNOFF_MIGRATION_VERSION ||
      preflight.pilotHealth?.item?.operations?.smoke?.latest?.migrationVersion ||
      "unknown",
    attestation,
    workerHealth: buildWorkerHealth(healthCapture),
    cronHealth: buildCronHealth(healthCapture),
    protectedHealth: healthCapture.protectedHealth,
    commands,
    manualChecks,
    requiredDrills: drillSummary,
    preflight: {
      executedAt: preflight.executedAt,
      environmentTag: preflight.environmentTag,
      expectedLaunchMode: preflight.expectedLaunchMode,
      safeLiveTestingConfirmed: preflight.safeLiveTestingConfirmed,
      safeDatabaseConfirmed: preflight.safeDatabaseConfirmed,
      requiredEnvironment: preflight.requiredEnvironment,
      warnings: preflight.warnings,
      toolchain: preflight.toolchain,
    },
    recommendation: "no_go",
    summary: null,
    liveEvidence,
    recordedAt,
  };

  const provisionalDecision = buildRecommendation({
    commands,
    manualChecks,
    attestation,
    workerHealth: payload.workerHealth,
    cronHealth: payload.cronHealth,
    protectedHealth: payload.protectedHealth,
    healthCapture,
    drillSummary,
    liveEvidence,
    attestationPersist,
    drillPersist,
    signoffPersist: { persisted: true, reason: null },
  });
  payload.recommendation = provisionalDecision.recommendation;
  payload.summary =
    provisionalDecision.blockers.join(" ") ||
    provisionalDecision.warnings.join(" ") ||
    "All required live evidence is present.";

  const signoffPersist = await persistSignoff(apiUrl, adminToken, payload);
  const finalDecision = buildRecommendation({
    commands,
    manualChecks,
    attestation,
    workerHealth: payload.workerHealth,
    cronHealth: payload.cronHealth,
    protectedHealth: payload.protectedHealth,
    healthCapture,
    drillSummary,
    liveEvidence,
    attestationPersist,
    drillPersist,
    signoffPersist,
  });
  payload.recommendation = finalDecision.recommendation;
  payload.summary =
    finalDecision.blockers.join(" ") ||
    finalDecision.warnings.join(" ") ||
    "All required live evidence is present.";

  let evidenceBundle = null;
  try {
    evidenceBundle = (await getJson(`${apiUrl}/api/admin/release/evidence`, adminToken)).item ?? null;
  } catch (error) {
    evidenceBundle = {
      generatedAt: recordedAt,
      activationGate: {
        allowed: false,
        blockers: [error instanceof Error ? error.message : String(error)],
      },
    };
  }

  const artifact = {
    generatedAt: recordedAt,
    signoff: payload,
    persistence: {
      attestation: attestationPersist,
      drills: drillPersist,
      signoff: signoffPersist,
    },
    decision: finalDecision,
    evidenceBundle,
  };
  const markdown = buildMarkdown(payload, evidenceBundle, finalDecision, artifact.persistence);

  fs.mkdirSync(path.dirname(markdownOutputFile), { recursive: true });
  fs.mkdirSync(path.dirname(jsonOutputFile), { recursive: true });
  fs.writeFileSync(markdownOutputFile, markdown);
  fs.writeFileSync(jsonOutputFile, JSON.stringify(artifact, null, 2));

  console.log(`[release-signoff] wrote ${markdownOutputFile}`);
  console.log(`[release-signoff] wrote ${jsonOutputFile}`);
  console.log(`[release-signoff] recommendation=${payload.recommendation}`);

  if (payload.recommendation === "no_go") {
    process.exit(1);
  }
}

function readString(value) {
  return typeof value === "string" && value.trim().length ? value.trim() : null;
}

main().catch((error) => {
  console.error("[release-signoff] FAIL");
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
