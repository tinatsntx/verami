#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const {
  cwd,
  getCommitSha,
  getReleasePaths,
  readString,
  runShellCommand,
  writeJsonFile,
} = require("./shared.cjs");
const {
  DEFAULT_REQUIRED_DRILL_MAX_AGE_HOURS,
  DRILL_LABELS,
  MANUAL_CHECK_LABELS,
  PHASE_LABEL,
  PHASE_SCHEMA_VERSION,
  REQUIRED_DRILL_KEYS,
} = require("./contract.cjs");

const { markdownOutputFile, jsonOutputFile, repoProofOutputFile } = getReleasePaths();

const liveCommandSpecs = [
  "npm run test:e2e",
  "npm run release:live:required",
  "npm run release:smoke:live",
  "npm run release:smoke:live-ui",
];

const manualCheckDefinitions = MANUAL_CHECK_LABELS;
const drillDefinitions = DRILL_LABELS;
const requiredPhase28DrillKeys = REQUIRED_DRILL_KEYS;

function runJsonScript(scriptName) {
  const result = spawnSync(process.execPath, [path.join("scripts", "release", scriptName), "--json"], {
    cwd,
    encoding: "utf8",
    maxBuffer: 1024 * 1024 * 20,
    env: process.env,
  });
  const stdout = (result.stdout || "").trim();
  const stderr = (result.stderr || "").trim();
  const raw = stdout || stderr;

  try {
    return {
      status: result.status ?? 1,
      parsed: JSON.parse(stdout || stderr || "{}"),
      raw,
    };
  } catch {
    return {
      status: result.status ?? 1,
      parsed: {
        ok: false,
        failures: [`${scriptName} returned non-JSON output. ${raw.slice(-2000)}`.trim()],
      },
      raw,
    };
  }
}

function getDefaultManualChecks() {
  return Object.keys(manualCheckDefinitions).reduce((acc, key) => {
    acc[key] = {
      status: "not_run",
      notes: null,
      evidenceLinks: [],
    };
    return acc;
  }, {});
}

function getDefaultAttestation(preflight, commitSha, recordedAt) {
  return {
    operatorName: "unknown",
    operatorRole: null,
    approverName: "unknown",
    approverRole: null,
    commitSha,
    apiUrlUsed: preflight.apiUrl || null,
    webUrlUsed: preflight.webUrl || null,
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
}

function getDefaultProtectedHealth(reasons) {
  const readinessReasons = Array.isArray(reasons) && reasons.length ? reasons : ["Protected live health capture is missing."];
  return {
    readinessStatus: "red",
    readinessRecommendation: "no_go",
    readinessReasons,
    worker: {
      status: "red",
      notes: readinessReasons.join(" "),
      summary: "No protected live worker health capture is attached to this signoff.",
      lastHeartbeatAt: null,
      lastProcessedJobAt: null,
      backlogCount: 0,
      failedCount: 0,
      oldestBacklogAgeMinutes: null,
    },
    cron: {
      status: "red",
      notes: readinessReasons.join(" "),
      summary: "No protected live cron health capture is attached to this signoff.",
      tasks: [],
    },
  };
}

function getDefaultRequiredDrills(drills) {
  return {
    totalRequired: requiredPhase28DrillKeys.length,
    completed: 0,
    failed: 0,
    missing: [...requiredPhase28DrillKeys],
    stale: [],
    items: Array.isArray(drills) ? drills : [],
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

function runCommand(command) {
  const result = runShellCommand(command);
  return {
    name: command,
    status: result.status === 0 ? "passed" : "failed",
    output: result.output,
    required: true,
  };
}

function notRunCommand(command, reason) {
  return {
    name: command,
    status: "not_run",
    output: reason,
    required: true,
  };
}

function getRequiredDrillMaxAgeHours() {
  const parsed = Number.parseInt(process.env.RELEASE_REQUIRED_DRILL_MAX_AGE_HOURS ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_REQUIRED_DRILL_MAX_AGE_HOURS;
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

  const items = [...latestByKey.values()];
  const missing = requiredPhase28DrillKeys.filter((key) => latestByKey.get(key)?.status !== "completed");
  const maxAgeHours = getRequiredDrillMaxAgeHours();
  const stale = items
    .filter((item) => requiredPhase28DrillKeys.includes(item.drillKey))
    .filter((item) => item.status === "completed")
    .filter((item) => {
      const age = hoursBetween(item.completedAt || item.recordedAt, nowIso);
      return age != null && age > maxAgeHours;
    })
    .map((item) => item.drillKey);

  return {
    totalRequired: requiredPhase28DrillKeys.length,
    completed: requiredPhase28DrillKeys.filter((key) => latestByKey.get(key)?.status === "completed").length,
    failed: requiredPhase28DrillKeys.filter((key) => latestByKey.get(key)?.status === "failed").length,
    missing,
    stale,
    items,
  };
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
      attempted: false,
      source: preflight.attestationSource,
      item: null,
      reason: "Preflight did not return an attestation payload.",
    };
  }

  if (preflight.attestationSource === "backend_capture") {
    return {
      persisted: true,
      attempted: false,
      source: "backend_capture",
      item: preflight.attestationCapture,
      reason: null,
    };
  }

  try {
    const response = await postJson(`${apiUrl}/api/admin/release/attestation`, token, preflight.attestationCapture);
    return {
      persisted: true,
      attempted: true,
      source: "file",
      item: response.item,
      reason: null,
    };
  } catch (error) {
    return {
      persisted: false,
      attempted: true,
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
      attempted: false,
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
    attempted: true,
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
    return { persisted: true, attempted: true, reason: null, item: response.item };
  } catch (error) {
    return {
      persisted: false,
      attempted: true,
      reason: error instanceof Error ? error.message : String(error),
      item: null,
    };
  }
}

function buildManagedRunnerMetadata() {
  const workflowRunId = readString(process.env.GITHUB_RUN_ID);
  const repository = readString(process.env.GITHUB_REPOSITORY);
  const serverUrl = readString(process.env.GITHUB_SERVER_URL) ?? "https://github.com";
  return {
    runnerType: process.env.GITHUB_ACTIONS === "true" ? "managed" : "local",
    environmentName: readString(process.env.GITHUB_ENVIRONMENT) ?? "pilot-live-signoff",
    workflowName: readString(process.env.GITHUB_WORKFLOW),
    workflowRunId,
    workflowRunAttempt: readString(process.env.GITHUB_RUN_ATTEMPT),
    workflowRunUrl:
      workflowRunId && repository ? `${serverUrl}/${repository}/actions/runs/${workflowRunId}` : null,
  };
}

function buildRecommendation(input) {
  const blockers = [];
  const warnings = [];

  if (!input.doctor.ok) {
    blockers.push(...(input.doctor.failures || []));
  }
  if (!input.preflight.ok) {
    blockers.push(...(input.preflight.failures || []));
  }
  if (!input.preflight.repoProof?.passed) {
    blockers.push("Repo-proof did not pass on the current release SHA.");
  }
  if (input.preflight.repoProof?.commitSha && input.preflight.repoProof.commitSha !== input.commitSha) {
    blockers.push(
      `Repo-proof commit SHA ${input.preflight.repoProof.commitSha} does not match signoff commit ${input.commitSha}.`,
    );
  }
  if (input.preflight.worktree && input.preflight.worktree.clean === false) {
    blockers.push("Worktree was dirty outside the approved release evidence outputs.");
  }
  blockers.push(...listRequiredCommandFailures(input.commands));
  blockers.push(...listManualFailures(input.manualChecks));

  if (!input.attestation.commitSha || input.attestation.commitSha !== input.commitSha) {
    blockers.push("Attestation commit SHA does not match the signoff commit.");
  }
  if (!input.attestation.apiUrlUsed || input.attestation.apiUrlUsed !== input.preflight.apiUrl) {
    blockers.push("Attestation does not confirm the correct API URL was used.");
  }
  if (!input.attestation.webUrlUsed || input.attestation.webUrlUsed !== input.preflight.webUrl) {
    blockers.push("Attestation does not confirm the correct web URL was used.");
  }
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
  if (!input.liveEvidence.healthCaptureRecordedAt) {
    blockers.push("Protected live health capture is missing.");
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
  if (input.healthCapture?.pilotReadiness?.recommendation !== "pilot_go") {
    blockers.push("Protected live health capture does not recommend go.");
  }
  if (input.healthCapture?.pilotReadiness?.freezeRecommended) {
    blockers.push("Current watch thresholds recommend freeze instead of activation.");
  }
  if (input.healthCapture?.backendHealth?.commitSha && input.healthCapture.backendHealth.commitSha !== input.commitSha) {
    blockers.push(
      `Protected live health capture commit SHA ${input.healthCapture.backendHealth.commitSha} does not match ${input.commitSha}.`,
    );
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
  if (input.drillSummary.items.some((item) => item.commitSha && item.commitSha !== input.commitSha)) {
    blockers.push("Drill evidence commit SHA does not match the signoff commit.");
  }
  if (input.drillSummary.failed > 0) {
    blockers.push("At least one required drill is marked failed.");
  }
  if (!input.attestationPersist.persisted && input.attestationPersist.attempted) {
    blockers.push(`Attestation persistence failed: ${input.attestationPersist.reason}`);
  }
  if (!input.drillPersist.persisted && input.drillPersist.attempted) {
    blockers.push(`Drill persistence failed: ${input.drillPersist.failures.join(" ")}`);
  }
  if (!input.signoffPersist.persisted && input.signoffPersist.attempted) {
    blockers.push(`Signoff persistence failed: ${input.signoffPersist.reason}`);
  }

  const uniqueBlockers = [...new Set(blockers)];
  const uniqueWarnings = [...new Set(warnings)];

  if (uniqueBlockers.length) {
    return {
      recommendation: "no_go",
      blockers: uniqueBlockers,
      warnings: uniqueWarnings,
    };
  }
  if (uniqueWarnings.length) {
    return {
      recommendation: "pilot_go_with_restrictions",
      blockers: uniqueBlockers,
      warnings: uniqueWarnings,
    };
  }
  return {
    recommendation: "pilot_go",
    blockers: uniqueBlockers,
    warnings: uniqueWarnings,
  };
}

function buildBlockerLedger(blockers, context) {
  return blockers.map((blocker) => {
    const lower = blocker.toLowerCase();
    if (lower.includes("node.js") || lower.includes("npm version")) {
      return {
        blocker,
        owner: "release operator",
        severity: "critical",
        evidence: [
          `node=${context.preflight.toolchain?.actualNode || "unknown"}`,
          `npm=${context.preflight.toolchain?.actualNpm || "unknown"}`,
        ],
        nextAction: "Re-run the release lane on the supported Node 20.19.x / npm 10.x toolchain.",
      };
    }
    if (lower.includes("repo-proof") || lower.includes("worktree")) {
      return {
        blocker,
        owner: "release operator",
        severity: "critical",
        evidence: [context.preflight.repoProof?.artifactPath || "docs/release-signoff/<date>-phase-2-9-repo-proof.json"],
        nextAction: "Run npm run release:repo-proof on the current commit from a clean worktree before live signoff.",
      };
    }
    if (lower.includes("attestation") || lower.includes("manual")) {
      return {
        blocker,
        owner: "launch operator",
        severity: "critical",
        evidence: ["Named operator/approver attestation captured in /admin/ops"],
        nextAction: "Capture or correct the live attestation and manual checks in /admin/ops, then re-run go/no-go.",
      };
    }
    if (lower.includes("drill")) {
      return {
        blocker,
        owner: "launch operator",
        severity: "critical",
        evidence: ["Backend drill records or drill JSON evidence"],
        nextAction: "Complete the required Phase 2.9 drills, attach evidence, and ensure the records are fresh.",
      };
    }
    if (lower.includes("health capture") || lower.includes("worker") || lower.includes("cron") || lower.includes("readiness")) {
      return {
        blocker,
        owner: "launch operator",
        severity: "critical",
        evidence: ["Protected /api/admin/pilot/health snapshot and release health capture"],
        nextAction: "Capture fresh protected live health on the release commit and resolve any red readiness conditions.",
      };
    }
    if (lower.includes("required command")) {
      return {
        blocker,
        owner: "release operator",
        severity: "critical",
        evidence: ["Live command output in the Phase 2.9 signoff artifact"],
        nextAction: "Fix the failing verification command and re-run the official release lane from repo-proof onward.",
      };
    }
    if (lower.includes("signoff persistence") || lower.includes("attestation persistence") || lower.includes("drill persistence")) {
      return {
        blocker,
        owner: "backend admin",
        severity: "high",
        evidence: ["Admin audit persistence result in the Phase 2.9 artifact"],
        nextAction: "Restore admin write access or token validity, then re-run the affected persistence step.",
      };
    }
    if (lower.includes("release_signoff_") || lower.includes("database_url")) {
      return {
        blocker,
        owner: "release operator",
        severity: "critical",
        evidence: ["Release environment variable inventory"],
        nextAction: "Export the required safe-environment variables and confirmations, then re-run preflight.",
      };
    }
    return {
      blocker,
      owner: "release operator",
      severity: "critical",
      evidence: ["Phase 2.9 signoff artifact"],
      nextAction: "Resolve the blocker and repeat the live signoff lane from repo-proof.",
    };
  });
}

function buildMarkdown(artifact) {
  const signoff = artifact.signoff;
  const blockerLines = artifact.decision.blockerLedger.length
    ? artifact.decision.blockerLedger
        .map(
          (item) =>
            `- ${item.blocker}\n  owner: ${item.owner} · severity: ${item.severity} · evidence: ${item.evidence.join(", ")} · next: ${item.nextAction}`,
        )
        .join("\n")
    : "- none";
  const repoProofLines = artifact.repoProof.commands
    .map((command) => `- ${command.name}: ${command.status}`)
    .join("\n");
  const liveCommandLines = artifact.liveCommands
    .map((command) => `- ${command.name}: ${command.status}`)
    .join("\n");
  const persistedLines = [
    `- repo-proof artifact: ${artifact.repoProof.artifactPath}`,
    `- phase artifact markdown: ${path.relative(cwd, markdownOutputFile).replace(/\\/g, "/")}`,
    `- phase artifact json: ${path.relative(cwd, jsonOutputFile).replace(/\\/g, "/")}`,
    `- backend attestation: ${artifact.persistence.attestation.persisted ? "yes" : "no"}`,
    `- backend drills: ${artifact.persistence.drills.persisted ? "yes" : "no"}`,
    `- backend signoff: ${artifact.persistence.signoff.persisted ? "yes" : "no"}`,
  ].join("\n");

  return `# Release Sign-Off Record (${artifact.generatedAt.slice(0, 10)})

## Phase

- Phase: ${PHASE_LABEL} managed release runner + human evidence closure
- Launch state: ${artifact.launchState}
- Recommendation: ${artifact.decision.recommendation}
- Commit: ${artifact.commitSha}
- Environment: ${signoff.environmentLabel} (${signoff.environmentTag || "unknown"})
- Runner: ${signoff.managedRunner?.runnerType || "local"}${signoff.managedRunner?.workflowRunUrl ? ` · ${signoff.managedRunner.workflowRunUrl}` : ""}

## Doctor

- Passed: ${artifact.doctor?.ok ? "yes" : "no"}
- Checked at: ${artifact.doctor?.checkedAt || "n/a"}

## Repo-Proof

- Passed: ${artifact.repoProof.passed ? "yes" : "no"}
- Recorded at: ${artifact.repoProof.recordedAt || "n/a"}
- Toolchain: node ${artifact.repoProof.toolchain.actualNode || "unknown"} / npm ${artifact.repoProof.toolchain.actualNpm || "unknown"}
- Artifact: ${artifact.repoProof.artifactPath}

${repoProofLines || "- no commands recorded"}

## Preflight

- Passed: ${artifact.preflight.ok ? "yes" : "no"}
- Expected launch mode: ${signoff.preflight.expectedLaunchMode}
- Required environment: ${signoff.preflight.requiredEnvironment.join(", ") || "none recorded"}
- Worktree clean: ${signoff.preflight.worktree?.clean ? "yes" : "no"}
- Preflight summary: ${artifact.preflight.summary || "n/a"}

## Live Lane

${liveCommandLines || "- no live commands recorded"}

## Evidence Persisted

${persistedLines}

## First Cohort

- Activated: ${artifact.activation.activated ? "yes" : "no"}
- Watch started: ${artifact.watch.started ? "yes" : "no"}
- Required checkpoints: ${artifact.watch.requiredCheckpoints.join(", ")}

## Blocker Ledger

${blockerLines}

## Human Follow-Up

${artifact.humanFollowUp.length ? artifact.humanFollowUp.map((item) => `- ${item}`).join("\n") : "- none"}
`;
}

function buildFallbackPreflight(run, commitSha) {
  return {
    ok: false,
    failures: Array.isArray(run.parsed?.failures) ? run.parsed.failures : ["Preflight did not produce a valid result."],
    warnings: [],
    summary: Array.isArray(run.parsed?.failures) ? run.parsed.failures.join(" ") : "Preflight failed.",
    commitSha,
    executedAt: new Date().toISOString(),
    environmentLabel: "unknown",
    environmentTag: "unknown",
    expectedLaunchMode: "unknown",
    requiredEnvironment: [],
    safeLiveTestingConfirmed: false,
    safeDatabaseConfirmed: false,
    toolchain: run.parsed?.toolchain || {
      requiredNode: null,
      requiredNpm: null,
      actualNode: process.version.replace(/^v/, ""),
      actualNpm: null,
    },
    worktree: run.parsed?.worktree || {
      clean: false,
      dirtyPaths: [],
      allowedDirtyPaths: [],
      unauthorizedDirtyPaths: [],
    },
    repoProof: run.parsed?.repoProof || {
      command: "npm run release:repo-proof",
      artifactPath: path.relative(cwd, repoProofOutputFile).replace(/\\/g, "/"),
      commitSha: null,
      recordedAt: null,
      passed: false,
      commands: [],
    },
    adminAuth: run.parsed?.adminAuth || {
      ok: false,
      failures: ["Admin auth check did not run."],
      warnings: [],
      checklist: [],
      endpoints: [],
    },
    attestationSource: "backend_capture",
    drillSource: "backend_capture",
    attestationCapture: null,
    drills: [],
    regionKey: "unknown",
    apiUrl: (process.env.VERAMI_API_URL || "https://duet-concierge.onrender.com").replace(/\/+$/, ""),
    webUrl: (process.env.VERAMI_WEB_URL || "https://verami-intake-web-node.onrender.com").replace(/\/+$/, ""),
  };
}

async function main() {
  const generatedAt = new Date().toISOString();
  const commitSha = getCommitSha();
  const doctorRun = runJsonScript("doctor.cjs");
  const doctor =
    doctorRun.parsed && typeof doctorRun.parsed === "object" && "ok" in doctorRun.parsed
      ? doctorRun.parsed
      : {
          ok: false,
          checkedAt: generatedAt,
          failures: Array.isArray(doctorRun.parsed?.failures) ? doctorRun.parsed.failures : ["Doctor failed."],
          warnings: [],
          adminAuth: { ok: false, failures: ["Doctor failed."], warnings: [], checklist: [], endpoints: [] },
        };
  runJsonScript("repo-proof.cjs");
  const preflightRun = runJsonScript("preflight.cjs");
  const preflight =
    preflightRun.parsed && typeof preflightRun.parsed === "object" && "ok" in preflightRun.parsed
      ? preflightRun.parsed
      : buildFallbackPreflight(preflightRun, commitSha);
  const recordedAt = new Date().toISOString();
  const attestationCapture = preflight.attestationCapture;
  const attestation = attestationCapture?.attestation ?? getDefaultAttestation(preflight, commitSha, recordedAt);
  const manualChecks = attestationCapture?.manualChecks ?? getDefaultManualChecks();
  const defaultProtectedHealth = getDefaultProtectedHealth(preflight.failures);
  const defaultDrills = getDefaultRequiredDrills(preflight.drills);
  const defaultWorkerHealth = {
    status: defaultProtectedHealth.worker.status,
    notes: defaultProtectedHealth.worker.notes,
    lastHeartbeatAt: defaultProtectedHealth.worker.lastHeartbeatAt,
    lastProcessedJobAt: defaultProtectedHealth.worker.lastProcessedJobAt,
    backlogCount: defaultProtectedHealth.worker.backlogCount,
    failedCount: defaultProtectedHealth.worker.failedCount,
  };
  const defaultCronHealth = {
    status: defaultProtectedHealth.cron.status,
    notes: defaultProtectedHealth.cron.notes,
    staleTaskCount: 0,
    taskCount: 0,
  };
  const blockedReason =
    [...(doctor.failures || []), ...(preflight.failures || [])].join(" ") ||
    "Doctor or preflight failed before the live command lane started.";
  let commands = liveCommandSpecs.map((command) => notRunCommand(command, blockedReason));
  let attestationPersist = {
    persisted: false,
    attempted: false,
    source: preflight.attestationSource,
    item: attestationCapture ?? null,
      reason: "Not attempted because doctor or preflight failed.",
    };
  let drillPersist = {
    persisted: false,
    attempted: false,
    source: preflight.drillSource,
    failures: doctor.ok && preflight.ok ? [] : ["Not attempted because doctor or preflight failed."],
    items: normalizeDrills(preflight.drills),
  };
  let healthCapture = null;
  let drillSummary = defaultDrills;
  let protectedHealth = defaultProtectedHealth;
  let workerHealth = defaultWorkerHealth;
  let cronHealth = defaultCronHealth;
  let signoffPersist = {
    persisted: false,
    attempted: false,
      reason: "Not attempted because doctor or preflight failed.",
      item: null,
    };

  if (doctor.ok && preflight.ok) {
    commands = liveCommandSpecs.map(runCommand);
    attestationPersist = await persistAttestation(preflight.apiUrl, process.env.RELEASE_SIGNOFF_ADMIN_TOKEN, preflight);
    drillPersist = await persistDrills(preflight.apiUrl, process.env.RELEASE_SIGNOFF_ADMIN_TOKEN, preflight);
    healthCapture = await captureProtectedHealth(
      preflight.apiUrl,
      process.env.RELEASE_SIGNOFF_ADMIN_TOKEN,
      preflight,
      recordedAt,
    );
    drillSummary = summarizeDrills(drillPersist.items, recordedAt);
    protectedHealth = healthCapture?.protectedHealth ?? defaultProtectedHealth;
    workerHealth = healthCapture ? buildWorkerHealth(healthCapture) : defaultWorkerHealth;
    cronHealth = healthCapture ? buildCronHealth(healthCapture) : defaultCronHealth;
  }

  const liveEvidence = {
    attestationSource: preflight.attestationSource || "backend_capture",
    attestationRecordedAt: attestationCapture?.recordedAt || null,
    healthCaptureRecordedAt: healthCapture?.capturedAt || null,
    healthCaptureFreshUntil:
      healthCapture?.capturedAt && healthCapture?.freshnessWindowMinutes
        ? new Date(new Date(healthCapture.capturedAt).getTime() + healthCapture.freshnessWindowMinutes * 60 * 1000).toISOString()
        : null,
    healthCaptureActor: readString(process.env.RELEASE_SIGNOFF_HEALTH_CAPTURE_ACTOR),
    healthCaptureEnvironmentTag: healthCapture?.environmentTag || null,
    drillSource: preflight.drillSource || "backend_capture",
    requiredDrillMaxAgeHours: getRequiredDrillMaxAgeHours(),
    bundleJsonPath: path.relative(cwd, jsonOutputFile).replace(/\\/g, "/"),
  };
  const managedRunner = buildManagedRunnerMetadata();

  const payload = {
    schemaVersion: PHASE_SCHEMA_VERSION,
    reviewer: process.env.RELEASE_SIGNOFF_REVIEWER || attestation.approverName || process.env.USERNAME || "unknown",
    environmentLabel: preflight.environmentLabel || "unknown",
    environmentTag: preflight.environmentTag || "unknown",
    commitSha,
    apiUrl: preflight.apiUrl,
    webUrl: preflight.webUrl,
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
      executedAt: preflight.executedAt || generatedAt,
      environmentTag: preflight.environmentTag || "unknown",
      expectedLaunchMode: preflight.expectedLaunchMode || "unknown",
      safeLiveTestingConfirmed: Boolean(preflight.safeLiveTestingConfirmed),
      safeDatabaseConfirmed: Boolean(preflight.safeDatabaseConfirmed),
      requiredEnvironment: Array.isArray(preflight.requiredEnvironment) ? preflight.requiredEnvironment : [],
      warnings: Array.isArray(preflight.warnings) ? preflight.warnings : [],
      toolchain: preflight.toolchain || {
        requiredNode: null,
        requiredNpm: null,
        actualNode: null,
        actualNpm: null,
      },
      worktree: preflight.worktree || {
        clean: false,
        dirtyPaths: [],
        allowedDirtyPaths: [],
        unauthorizedDirtyPaths: [],
      },
      repoProof: preflight.repoProof || {
        command: "npm run release:repo-proof",
        artifactPath: path.relative(cwd, repoProofOutputFile).replace(/\\/g, "/"),
        commitSha: null,
        recordedAt: null,
        passed: false,
        commands: [],
      },
    },
    recommendation: "no_go",
    summary: null,
    liveEvidence,
    managedRunner,
    recordedAt,
  };

  let decision = buildRecommendation({
    commitSha,
    doctor,
    preflight,
    commands,
    manualChecks,
    attestation,
    workerHealth,
    cronHealth,
    protectedHealth,
    healthCapture,
    drillSummary,
    liveEvidence,
    attestationPersist,
    drillPersist,
    signoffPersist,
  });
  payload.recommendation = decision.recommendation;
  payload.summary = decision.blockers.join(" ") || decision.warnings.join(" ") || "All required live evidence is present.";

  if (doctor.ok && preflight.ok) {
    signoffPersist = await persistSignoff(preflight.apiUrl, process.env.RELEASE_SIGNOFF_ADMIN_TOKEN, payload);
    decision = buildRecommendation({
      commitSha,
      doctor,
      preflight,
      commands,
      manualChecks,
      attestation,
      workerHealth,
      cronHealth,
      protectedHealth,
      healthCapture,
      drillSummary,
      liveEvidence,
      attestationPersist,
      drillPersist,
      signoffPersist,
    });
    payload.recommendation = decision.recommendation;
    payload.summary =
      decision.blockers.join(" ") || decision.warnings.join(" ") || "All required live evidence is present.";
  }

  let evidenceBundle = null;
  if (doctor.ok && preflight.ok) {
    try {
      evidenceBundle = (await getJson(`${preflight.apiUrl}/api/admin/release/evidence`, process.env.RELEASE_SIGNOFF_ADMIN_TOKEN)).item ?? null;
    } catch (error) {
      evidenceBundle = {
        generatedAt,
        activationGate: {
          allowed: false,
          blockers: [error instanceof Error ? error.message : String(error)],
        },
      };
    }
  } else {
    evidenceBundle = {
      generatedAt,
      activationGate: {
        allowed: false,
        blockers: [...decision.blockers],
      },
    };
  }

  const artifact = {
    generatedAt,
    phase: PHASE_LABEL,
    doctor,
    commitSha,
    launchState: decision.recommendation === "pilot_go" ? "GO" : "NO_GO/FREEZE",
    repoProof: {
      passed: Boolean(preflight.repoProof?.passed),
      recordedAt: preflight.repoProof?.recordedAt || null,
      commitSha: preflight.repoProof?.commitSha || null,
      artifactPath: preflight.repoProof?.artifactPath || path.relative(cwd, repoProofOutputFile).replace(/\\/g, "/"),
      toolchain: payload.preflight.toolchain,
      commands: Array.isArray(preflight.repoProof?.commands) ? preflight.repoProof.commands : [],
    },
    preflight,
    liveCommands: commands,
    signoff: payload,
    persistence: {
      attestation: attestationPersist,
      drills: drillPersist,
      signoff: signoffPersist,
    },
    decision: {
      recommendation: decision.recommendation,
      blockers: decision.blockers,
      warnings: decision.warnings,
      freezeReason: decision.blockers[0] ?? null,
      blockerLedger: buildBlockerLedger(decision.blockers, { preflight: payload.preflight }),
    },
    activation: {
      activated: false,
      attempted: false,
      event: null,
      blockers: evidenceBundle?.activationGate?.blockers || decision.blockers,
    },
    watch: {
      started: false,
      requiredCheckpoints: ["T+1h", "T+6h", "T+24h", "T+48h", "T+72h"],
    },
    evidenceBundle,
    humanFollowUp:
      decision.recommendation === "pilot_go"
        ? [
            "Run npm run release:activate:first-cohort with the explicit activation confirmation in the safe environment.",
            "Begin the 72-hour watch and record T+1h, T+6h, T+24h, T+48h, and T+72h checkpoints.",
          ]
        : [
            "Resolve the first blocker in the ledger, then re-run npm run release:doctor.",
            "Capture named human attestation, protected live health, and the required Phase 2.9 drills in /admin/ops.",
            "Re-run npm run release:preflight:live and npm run release:go-no-go from the protected environment after the blockers are cleared.",
          ],
  };

  const markdown = buildMarkdown(artifact);

  fs.mkdirSync(path.dirname(markdownOutputFile), { recursive: true });
  fs.writeFileSync(markdownOutputFile, markdown);
  writeJsonFile(jsonOutputFile, artifact);

  console.log(`[release-signoff] wrote ${markdownOutputFile}`);
  console.log(`[release-signoff] wrote ${jsonOutputFile}`);
  console.log(`[release-signoff] recommendation=${payload.recommendation}`);

  if (payload.recommendation !== "pilot_go") {
    process.exit(1);
  }
}

main().catch((error) => {
  console.error("[release-signoff] FAIL");
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
