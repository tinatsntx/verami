#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const cwd = process.cwd();
const recordedAt = new Date().toISOString();
const outputFile =
  process.env.RELEASE_SIGNOFF_OUTPUT ||
  path.join(cwd, "docs", "release-signoff", `${recordedAt.slice(0, 10)}-phase-2-6.md`);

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

function normalizeHealthStatus(value) {
  if (value === "green" || value === "yellow" || value === "red") {
    return value;
  }
  if (value === "healthy") return "green";
  if (value === "watch") return "yellow";
  if (value === "alert") return "red";
  return "red";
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

function normalizeManualChecks(attestation) {
  const checks = {};
  for (const key of Object.keys(manualCheckDefinitions)) {
    const item = attestation?.manualChecks?.[key] || {};
    checks[key] = {
      status: item.status || "not_run",
      notes: typeof item.notes === "string" && item.notes.trim() ? item.notes.trim() : null,
      evidenceLinks: Array.isArray(item.evidenceLinks)
        ? item.evidenceLinks.filter((entry) => typeof entry === "string" && entry.trim()).map((entry) => entry.trim())
        : [],
    };
  }
  return checks;
}

function buildProtectedHealth(pilotHealth) {
  const item = pilotHealth?.item || {};
  const worker = item?.operations?.worker || {};
  const cron = item?.operations?.cron || {};
  const tasks = Array.isArray(cron.tasks) ? cron.tasks : [];

  return {
    readinessStatus: normalizeHealthStatus(item?.readiness?.status),
    readinessRecommendation:
      item?.readiness?.recommendation === "pilot_go" ||
      item?.readiness?.recommendation === "pilot_go_with_restrictions"
        ? item.readiness.recommendation
        : "no_go",
    readinessReasons: Array.isArray(item?.readiness?.reasons) ? item.readiness.reasons : [],
    worker: {
      status: normalizeHealthStatus(worker.status),
      notes: worker.reasons?.length ? worker.reasons.join(" ") : worker.summary || null,
      summary: worker.summary || null,
      lastHeartbeatAt: worker.lastHeartbeatAt || worker.latestAttemptAt || null,
      lastProcessedJobAt: worker.lastProcessedJobAt || worker.latestPublishedAt || null,
      backlogCount: Number.isFinite(worker.unpublishedCount) ? worker.unpublishedCount : 0,
      failedCount: Number.isFinite(worker.failedCount) ? worker.failedCount : 0,
      oldestBacklogAgeMinutes:
        worker.oldestUnpublishedAgeMinutes == null ? null : worker.oldestUnpublishedAgeMinutes,
    },
    cron: {
      status: normalizeHealthStatus(cron.status),
      notes: Array.isArray(cron.reasons) && cron.reasons.length ? cron.reasons.join(" ") : cron.summary || null,
      summary: cron.summary || null,
      tasks: tasks.map((task) => ({
        key: task.key || "unknown",
        label: task.label || "Unknown task",
        status: normalizeHealthStatus(task.status),
        lastSuccessAt: task.lastSuccessAt || null,
        lastAttemptAt: task.lastAttemptAt || null,
        backlogCount: Number.isFinite(task.backlogCount) ? task.backlogCount : 0,
        errorCount: Number.isFinite(task.errorCount) ? task.errorCount : 0,
        staleMinutes: task.staleMinutes == null ? null : task.staleMinutes,
        summary: task.summary || null,
      })),
    },
  };
}

function summarizeDrills(drills) {
  const latestByKey = new Map();
  const sorted = [...drills].sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime());
  for (const drill of sorted) {
    if (!latestByKey.has(drill.drillKey)) {
      latestByKey.set(drill.drillKey, drill);
    }
  }

  const items = Object.keys(drillDefinitions)
    .map((key) => latestByKey.get(key))
    .filter(Boolean);
  const missing = Object.keys(drillDefinitions).filter((key) => latestByKey.get(key)?.status !== "completed");

  return {
    totalRequired: Object.keys(drillDefinitions).length,
    completed: items.filter((item) => item.status === "completed").length,
    failed: items.filter((item) => item.status === "failed").length,
    missing,
    items,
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

async function persistDrills(apiUrl, token, drills) {
  const failures = [];
  for (const drill of drills) {
    try {
      await postJson(`${apiUrl}/api/admin/release/drills`, token, drill);
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }
  return failures;
}

async function persistSignoff(apiUrl, token, payload) {
  try {
    await postJson(`${apiUrl}/api/admin/release/signoff`, token, payload);
    return { persisted: true, reason: null };
  } catch (error) {
    return {
      persisted: false,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

function listRequiredCommandFailures(commands) {
  return commands
    .filter((command) => command.required && command.status !== "passed")
    .map((command) => `Required command did not pass: ${command.name}.`);
}

function listManualFailures(manualChecks) {
  return Object.keys(manualCheckDefinitions)
    .filter((key) => manualChecks[key].status !== "passed")
    .map((key) => `${manualCheckDefinitions[key]} is not attested as passed.`);
}

function buildRecommendation({ commands, manualChecks, attestation, protectedHealth, drillSummary, persistResult, drillPersistFailures }) {
  const blockers = [
    ...listRequiredCommandFailures(commands),
    ...listManualFailures(manualChecks),
  ];
  const warnings = [];

  if (!attestation.correctUrlsConfirmed) {
    blockers.push("Attestation does not confirm the correct URLs were used.");
  }
  if (!attestation.correctLaunchModeConfirmed) {
    blockers.push("Attestation does not confirm the intended launch mode.");
  }
  if (protectedHealth.worker.status === "red") {
    blockers.push("Protected worker health is red.");
  } else if (protectedHealth.worker.status === "yellow") {
    warnings.push("Protected worker health is yellow.");
  }
  if (protectedHealth.cron.status === "red") {
    blockers.push("Protected cron health is red.");
  } else if (protectedHealth.cron.status === "yellow") {
    warnings.push("Protected cron health is yellow.");
  }
  if (drillSummary.missing.length) {
    blockers.push(
      `Required drills are missing completed evidence: ${drillSummary.missing
        .map((key) => drillDefinitions[key])
        .join(", ")}.`,
    );
  }
  if (drillSummary.failed > 0) {
    blockers.push("At least one required drill is marked failed.");
  }
  if (!persistResult.persisted) {
    blockers.push(`Signoff persistence failed: ${persistResult.reason}`);
  }
  if (drillPersistFailures.length) {
    blockers.push(`Drill persistence failed: ${drillPersistFailures.join(" ")}`);
  }
  if (protectedHealth.readinessStatus === "yellow") {
    warnings.push("Protected readiness snapshot is yellow.");
  }
  if (protectedHealth.readinessStatus === "red") {
    blockers.push("Protected readiness snapshot is red.");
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

function buildMarkdown(payload, persistResult, drillPersistFailures) {
  const commandLines = payload.commands
    .map((command) => `- ${command.name}: ${command.status}`)
    .join("\n");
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
        `- ${drillDefinitions[item.drillKey]}: ${item.status} · operator ${item.operatorName} · ${item.recordedAt} · ${item.evidenceLinks.join(", ") || "no evidence links"}`,
    )
    .join("\n");
  const cronTaskLines = payload.protectedHealth.cron.tasks
    .map(
      (task) =>
        `- ${task.label}: ${task.status} · last success ${task.lastSuccessAt || "n/a"} · backlog ${task.backlogCount} · errors ${task.errorCount}`,
    )
    .join("\n");

  return `# Release Sign-Off Record (${payload.recordedAt.slice(0, 10)})

## Environment

- Reviewer: ${payload.reviewer}
- Operator: ${payload.attestation.operatorName}
- Approver: ${payload.attestation.approverName}
- Environment: ${payload.environmentLabel}
- Commit SHA: ${payload.commitSha}
- API URL: ${payload.apiUrl}
- Web URL: ${payload.webUrl}
- Migration version: ${payload.migrationVersion}
- Recommendation: ${payload.recommendation}

## Preflight

- Environment tag: ${payload.preflight.environmentTag}
- Expected launch mode: ${payload.preflight.expectedLaunchMode}
- Safe live testing confirmed: ${payload.preflight.safeLiveTestingConfirmed ? "yes" : "no"}
- Safe non-production database confirmed: ${payload.preflight.safeDatabaseConfirmed ? "yes" : "no"}
- Required environment: ${payload.preflight.requiredEnvironment.join(", ")}
- Preflight warnings: ${payload.preflight.warnings.length ? payload.preflight.warnings.join(" ") : "none"}

## Attestation

- Started: ${payload.attestation.startedAt}
- Ended: ${payload.attestation.endedAt}
- Correct URLs confirmed: ${payload.attestation.correctUrlsConfirmed ? "yes" : "no"}
- Correct launch mode confirmed: ${payload.attestation.correctLaunchModeConfirmed ? "yes" : "no"}
- Expected launch mode: ${payload.attestation.expectedLaunchMode}
- Observed launch mode: ${payload.attestation.observedLaunchMode || "n/a"}
- Notes: ${payload.attestation.notes || "n/a"}
- Evidence links: ${payload.attestation.evidenceLinks.join(", ") || "none"}

## Command Results

${commandLines}

## Manual Checks

${manualLines}

## Protected Worker / Cron Health

- Readiness snapshot: ${payload.protectedHealth.readinessStatus} (${payload.protectedHealth.readinessRecommendation})
- Readiness reasons: ${payload.protectedHealth.readinessReasons.join(" ") || "none"}
- Worker: ${payload.workerHealth.status} · backlog ${payload.workerHealth.backlogCount} · failed ${payload.workerHealth.failedCount} · heartbeat ${payload.workerHealth.lastHeartbeatAt || "n/a"} · processed ${payload.workerHealth.lastProcessedJobAt || "n/a"}
- Worker notes: ${payload.workerHealth.notes || "none"}
- Cron: ${payload.cronHealth.status} · stale tasks ${payload.cronHealth.staleTaskCount} / ${payload.cronHealth.taskCount}
- Cron notes: ${payload.cronHealth.notes || "none"}

${cronTaskLines || "- No cron tasks returned."}

## Drill Evidence

- Completed: ${payload.requiredDrills.completed}/${payload.requiredDrills.totalRequired}
- Failed: ${payload.requiredDrills.failed}
- Missing: ${payload.requiredDrills.missing.map((key) => drillDefinitions[key]).join(", ") || "none"}

${drillLines || "- No drill evidence recorded."}

## Persistence

- Drill evidence persisted: ${drillPersistFailures.length ? `no (${drillPersistFailures.join(" ")})` : "yes"}
- Signoff persisted: ${persistResult.persisted ? "yes" : `no (${persistResult.reason})`}

## Summary

${payload.summary || "No summary provided."}
`;
}

async function main() {
  const preflight = runPreflight();
  const apiUrl = preflight.apiUrl;
  const webUrl = preflight.webUrl;
  const adminToken = process.env.RELEASE_SIGNOFF_ADMIN_TOKEN;

  const commands = commandSpecs.map(runCommand);
  const manualChecks = normalizeManualChecks(preflight.attestation);
  const protectedHealth = buildProtectedHealth(preflight.pilotHealth);
  const drills = Array.isArray(preflight.drills) ? preflight.drills : [];
  const drillSummary = summarizeDrills(drills);
  const workerHealth = {
    status: protectedHealth.worker.status,
    notes: protectedHealth.worker.notes,
    lastHeartbeatAt: protectedHealth.worker.lastHeartbeatAt,
    lastProcessedJobAt: protectedHealth.worker.lastProcessedJobAt,
    backlogCount: protectedHealth.worker.backlogCount,
    failedCount: protectedHealth.worker.failedCount,
  };
  const cronHealth = {
    status: protectedHealth.cron.status,
    notes: protectedHealth.cron.notes,
    staleTaskCount: protectedHealth.cron.tasks.filter((task) => task.status !== "green").length,
    taskCount: protectedHealth.cron.tasks.length,
  };

  const attestation = {
    operatorName: preflight.attestation.operatorName,
    approverName: preflight.attestation.approverName,
    startedAt: preflight.attestation.startedAt,
    endedAt: preflight.attestation.endedAt,
    correctUrlsConfirmed: Boolean(preflight.attestation.correctUrlsConfirmed),
    correctLaunchModeConfirmed: Boolean(preflight.attestation.correctLaunchModeConfirmed),
    expectedLaunchMode: preflight.attestation.expectedLaunchMode,
    observedLaunchMode: preflight.attestation.observedLaunchMode || null,
    notes: preflight.attestation.notes || null,
    evidenceLinks: Array.isArray(preflight.attestation.evidenceLinks) ? preflight.attestation.evidenceLinks : [],
  };

  const drillPersistFailures = await persistDrills(apiUrl, adminToken, drills);
  const provisionalPayload = {
    schemaVersion: "phase_2_6",
    reviewer: process.env.RELEASE_SIGNOFF_REVIEWER || attestation.approverName || process.env.USERNAME || "unknown",
    environmentLabel: preflight.environmentLabel,
    commitSha: getCommitSha(),
    apiUrl,
    webUrl,
    migrationVersion:
      process.env.RELEASE_SIGNOFF_MIGRATION_VERSION ||
      preflight.pilotHealth?.item?.operations?.smoke?.latest?.migrationVersion ||
      "unknown",
    attestation,
    workerHealth,
    cronHealth,
    protectedHealth,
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
    },
    recommendation: "no_go",
    summary: null,
    recordedAt,
  };

  const provisionalDecision = buildRecommendation({
    commands,
    manualChecks,
    attestation,
    protectedHealth,
    drillSummary,
    persistResult: { persisted: true, reason: null },
    drillPersistFailures,
  });

  provisionalPayload.recommendation = provisionalDecision.recommendation;
  provisionalPayload.summary =
    provisionalDecision.blockers.join(" ") ||
    provisionalDecision.warnings.join(" ") ||
    "All required live evidence is present.";

  const persistResult = await persistSignoff(apiUrl, adminToken, provisionalPayload);
  const finalDecision = buildRecommendation({
    commands,
    manualChecks,
    attestation,
    protectedHealth,
    drillSummary,
    persistResult,
    drillPersistFailures,
  });

  provisionalPayload.recommendation = finalDecision.recommendation;
  provisionalPayload.summary =
    finalDecision.blockers.join(" ") ||
    finalDecision.warnings.join(" ") ||
    "All required live evidence is present.";

  const markdown = buildMarkdown(provisionalPayload, persistResult, drillPersistFailures);
  fs.mkdirSync(path.dirname(outputFile), { recursive: true });
  fs.writeFileSync(outputFile, markdown);

  console.log(`[release-signoff] wrote ${outputFile}`);
  console.log(`[release-signoff] recommendation=${provisionalPayload.recommendation}`);

  if (provisionalPayload.recommendation === "no_go") {
    process.exit(1);
  }
}

main().catch((error) => {
  console.error("[release-signoff] FAIL");
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
