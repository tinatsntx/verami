#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const {
  cwd,
  getCommitSha,
  getReleasePaths,
  readString,
  runShellCommand,
  writeJsonFile,
} = require('./shared.cjs');
const {
  DEFAULT_REQUIRED_DRILL_MAX_AGE_HOURS,
  DRILL_LABELS,
  MANUAL_CHECK_LABELS,
  PHASE_LABEL,
  PHASE_SCHEMA_VERSION,
  REQUIRED_DRILL_KEYS,
} = require('./contract.cjs');

const { markdownOutputFile, jsonOutputFile, repoProofOutputFile } = getReleasePaths();

const liveCommandSpecs = [
  'npm run test:e2e',
  'npm run release:live:required',
  'npm run release:smoke:live',
  'npm run release:smoke:live-ui',
];

const manualCheckDefinitions = MANUAL_CHECK_LABELS;
const drillDefinitions = DRILL_LABELS;
const requiredDrillKeys = REQUIRED_DRILL_KEYS;

function readBooleanFlag(value) {
  return /^(1|true|yes)$/i.test(String(value ?? '').trim());
}

function runJsonScript(scriptName) {
  const result = spawnSync(
    process.execPath,
    [path.join('scripts', 'release', scriptName), '--json'],
    {
      cwd,
      encoding: 'utf8',
      maxBuffer: 1024 * 1024 * 20,
      env: process.env,
    },
  );
  const stdout = (result.stdout || '').trim();
  const stderr = (result.stderr || '').trim();
  const raw = stdout || stderr;

  try {
    return {
      status: result.status ?? 1,
      parsed: JSON.parse(stdout || stderr || '{}'),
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
    acc[key] = { status: 'not_run', notes: null, evidenceLinks: [] };
    return acc;
  }, {});
}

function getDefaultAttestation(preflight, commitSha, recordedAt) {
  return {
    operatorName: 'unknown',
    operatorRole: null,
    approverName: 'unknown',
    approverRole: null,
    commitSha,
    apiUrlUsed: preflight.apiUrl || null,
    webUrlUsed: preflight.webUrl || null,
    startedAt: recordedAt,
    endedAt: recordedAt,
    correctUrlsConfirmed: false,
    correctLaunchModeConfirmed: false,
    goNoGoCriteriaAcknowledged: false,
    expectedLaunchMode: preflight.expectedLaunchMode || 'unknown',
    observedLaunchMode: null,
    notes: null,
    evidenceLinks: [],
  };
}

function getDefaultProtectedHealth(reasons) {
  const readinessReasons =
    Array.isArray(reasons) && reasons.length
      ? reasons
      : ['Protected live health capture is missing.'];
  return {
    readinessStatus: 'red',
    readinessRecommendation: 'no_go',
    readinessReasons,
    worker: {
      status: 'red',
      notes: readinessReasons.join(' '),
      summary: 'No protected live worker health capture is attached to this signoff.',
      lastHeartbeatAt: null,
      lastProcessedJobAt: null,
      backlogCount: 0,
      failedCount: 0,
      oldestBacklogAgeMinutes: null,
    },
    cron: {
      status: 'red',
      notes: readinessReasons.join(' '),
      summary: 'No protected live cron health capture is attached to this signoff.',
      tasks: [],
    },
  };
}

function getDefaultRequiredDrills(drills, nowIso) {
  return summarizeDrills(drills, nowIso);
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
    staleTaskCount: tasks.filter((task) => task.status !== 'green').length,
    taskCount: tasks.length,
  };
}

function runCommand(command) {
  const result = runShellCommand(command);
  return {
    name: command,
    status: result.status === 0 ? 'passed' : 'failed',
    output: result.output,
    required: true,
  };
}

function notRunCommand(command, reason) {
  return { name: command, status: 'not_run', output: reason, required: true };
}

function getRequiredDrillMaxAgeHours() {
  const parsed = Number.parseInt(process.env.RELEASE_REQUIRED_DRILL_MAX_AGE_HOURS ?? '', 10);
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
  const missing = requiredDrillKeys.filter((key) => latestByKey.get(key)?.status !== 'completed');
  const maxAgeHours = getRequiredDrillMaxAgeHours();
  const stale = items
    .filter((item) => requiredDrillKeys.includes(item.drillKey))
    .filter((item) => item.status === 'completed')
    .filter((item) => {
      const age = hoursBetween(item.completedAt || item.recordedAt, nowIso);
      return age != null && age > maxAgeHours;
    })
    .map((item) => item.drillKey);

  return {
    totalRequired: requiredDrillKeys.length,
    completed: requiredDrillKeys.filter((key) => latestByKey.get(key)?.status === 'completed')
      .length,
    failed: requiredDrillKeys.filter((key) => latestByKey.get(key)?.status === 'failed').length,
    missing,
    stale,
    items,
  };
}

function listRequiredCommandFailures(commands, options = {}) {
  const includeNotRun = options.includeNotRun !== false;
  return commands
    .filter((command) => command.required && command.status !== 'passed')
    .filter((command) => includeNotRun || command.status !== 'not_run')
    .map((command) => `Required command did not pass: ${command.name}.`);
}

function hasOperatorEnvFailureText(value) {
  const lower = String(value ?? '').toLowerCase();
  return (
    lower.includes('database_url') ||
    lower.includes('release_signoff_admin_token') ||
    lower.includes('env contract is incomplete') ||
    lower.includes('admin auth check was skipped')
  );
}

function repoProofFailuresAreOperatorBlocked(repoProof) {
  if (!repoProof || repoProof.passed) {
    return false;
  }

  const failures = Array.isArray(repoProof.failures) ? repoProof.failures : [];
  const failedCommands = Array.isArray(repoProof.commands)
    ? repoProof.commands.filter((command) => command.status === 'failed')
    : [];

  if (failedCommands.length === 0) {
    return false;
  }

  return (
    failedCommands.every((command) => hasOperatorEnvFailureText(command.output)) &&
    failures.every((failure) => {
      const lower = String(failure ?? '').toLowerCase();
      return (
        lower.includes('repo-proof command did not pass') || hasOperatorEnvFailureText(failure)
      );
    })
  );
}

function listManualFailures(manualChecks) {
  return Object.keys(manualCheckDefinitions)
    .filter((key) => manualChecks[key]?.status !== 'passed')
    .map((key) => `${manualCheckDefinitions[key]} is not attested as passed.`);
}

async function postJson(url, token, payload) {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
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
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `GET ${url} failed (${response.status})`);
  }
  return await response.json();
}

function buildManagedRunnerMetadata(dryRun) {
  const workflowRunId = readString(process.env.GITHUB_RUN_ID);
  const repository = readString(process.env.GITHUB_REPOSITORY);
  const serverUrl = readString(process.env.GITHUB_SERVER_URL) ?? 'https://github.com';
  return {
    runnerType: process.env.GITHUB_ACTIONS === 'true' ? 'managed' : 'local',
    environmentName:
      readString(process.env.RELEASE_SIGNOFF_WORKFLOW_ENVIRONMENT) ??
      readString(process.env.GITHUB_ENVIRONMENT) ??
      (dryRun ? 'pilot-release-dry-run' : 'pilot-live-signoff'),
    workflowName: readString(process.env.GITHUB_WORKFLOW),
    workflowRunId,
    workflowRunAttempt: readString(process.env.GITHUB_RUN_ATTEMPT),
    workflowRunUrl:
      workflowRunId && repository
        ? `${serverUrl}/${repository}/actions/runs/${workflowRunId}`
        : null,
  };
}

function buildReleaseMetadata({
  preflight,
  attestation,
  commitSha,
  recordedAt,
  dryRun,
  managedRunner,
}) {
  return {
    releaseSha: commitSha,
    environmentLabel: preflight.environmentLabel || 'unknown',
    expectedLaunchMode: preflight.expectedLaunchMode || attestation.expectedLaunchMode || 'unknown',
    workflowRunId: managedRunner.workflowRunId || null,
    workflowRunUrl: managedRunner.workflowRunUrl || null,
    operatorName: attestation.operatorName || null,
    approverName: attestation.approverName || null,
    recordedAt,
    dryRun,
    source: managedRunner.runnerType === 'managed' ? 'managed_runner' : 'unknown',
  };
}

function attachReleaseMetadataToAttestation(item, releaseMetadata) {
  if (!item) {
    return null;
  }
  return {
    ...item,
    releaseMetadata: {
      ...releaseMetadata,
      environmentLabel: item.environmentLabel || releaseMetadata.environmentLabel,
      expectedLaunchMode:
        item.attestation?.expectedLaunchMode || releaseMetadata.expectedLaunchMode,
      operatorName: item.attestation?.operatorName || releaseMetadata.operatorName,
      approverName: item.attestation?.approverName || releaseMetadata.approverName,
      recordedAt: item.recordedAt || releaseMetadata.recordedAt,
    },
  };
}

function attachReleaseMetadataToDrills(drills, releaseMetadata) {
  return normalizeDrills(drills).map((drill) => ({
    ...drill,
    releaseMetadata: {
      ...releaseMetadata,
      releaseSha: drill.commitSha || releaseMetadata.releaseSha,
      environmentLabel: drill.environmentLabel || releaseMetadata.environmentLabel,
      operatorName: drill.operatorName || releaseMetadata.operatorName,
      approverName: drill.reviewerName || releaseMetadata.approverName,
      recordedAt: drill.recordedAt || releaseMetadata.recordedAt,
    },
  }));
}

function attachReleaseMetadataToHealthCapture(item, releaseMetadata) {
  if (!item) {
    return null;
  }
  return {
    ...item,
    releaseMetadata: {
      ...releaseMetadata,
      releaseSha: item.backendHealth?.commitSha || releaseMetadata.releaseSha,
      environmentLabel: item.environmentLabel || releaseMetadata.environmentLabel,
      expectedLaunchMode: releaseMetadata.expectedLaunchMode,
      recordedAt: item.capturedAt || releaseMetadata.recordedAt,
    },
  };
}

async function persistAttestation(apiUrl, token, preflight, releaseMetadata) {
  if (!preflight.attestationCapture) {
    return {
      persisted: false,
      attempted: false,
      source: preflight.attestationSource,
      item: null,
      reason: 'Preflight did not return an attestation payload.',
    };
  }

  if (preflight.attestationSource === 'backend_capture') {
    return {
      persisted: true,
      attempted: false,
      source: 'backend_capture',
      item: attachReleaseMetadataToAttestation(preflight.attestationCapture, releaseMetadata),
      reason: null,
    };
  }

  const payload = attachReleaseMetadataToAttestation(preflight.attestationCapture, releaseMetadata);
  try {
    const response = await postJson(`${apiUrl}/api/admin/release/attestation`, token, payload);
    return { persisted: true, attempted: true, source: 'file', item: response.item, reason: null };
  } catch (error) {
    return {
      persisted: false,
      attempted: true,
      source: 'file',
      item: payload,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

async function persistDrills(apiUrl, token, preflight, releaseMetadata) {
  const items = attachReleaseMetadataToDrills(preflight.drills, releaseMetadata);
  if (preflight.drillSource === 'backend_capture') {
    return {
      persisted: true,
      attempted: false,
      source: 'backend_capture',
      failures: [],
      items,
    };
  }

  const failures = [];
  for (const drill of items) {
    try {
      await postJson(`${apiUrl}/api/admin/release/drills`, token, drill);
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }

  return {
    persisted: failures.length === 0,
    attempted: true,
    source: 'file',
    failures,
    items,
  };
}

async function captureProtectedHealth(apiUrl, token, preflight, releaseMetadata, recordedAt) {
  const response = await postJson(`${apiUrl}/api/admin/release/health/capture`, token, {
    environmentLabel: preflight.environmentLabel,
    environmentTag: preflight.environmentTag,
    regionKey: preflight.regionKey,
    capturedAt: recordedAt,
    notes: `Captured by release:signoff before final recommendation (${releaseMetadata.dryRun ? 'dry_run' : 'live'}).`,
    releaseMetadata: {
      ...releaseMetadata,
      recordedAt,
    },
  });
  return attachReleaseMetadataToHealthCapture(response.item, releaseMetadata);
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

function classifyOperatorDispatchBlocker(blocker) {
  const lower = blocker.toLowerCase();
  return (
    lower.includes('database_url is required') ||
    lower.includes('db-backed live verification') ||
    lower.includes('operator') ||
    lower.includes('approver') ||
    lower.includes('attestation') ||
    lower.includes('drill evidence') ||
    lower.includes('release_signoff_admin_token') ||
    lower.includes('protected admin endpoint') ||
    lower.includes('protected live health capture is missing') ||
    lower.includes('workflow run audit trail') ||
    lower.includes('awaiting operator dispatch') ||
    lower.includes('protected evidence request failed (401') ||
    lower.includes('protected pilot health check failed (401') ||
    lower.includes('authorization')
  );
}

function determineAuthoritativeOutcome({ dryRun, blockers, repoProofOperatorBlocked }) {
  const isOperatorDispatchBlocker = (blocker) => {
    const lower = blocker.toLowerCase();
    if (classifyOperatorDispatchBlocker(blocker)) {
      return true;
    }
    return (
      repoProofOperatorBlocked &&
      (lower.includes('repo-proof did not pass') ||
        lower.includes('repo-proof command did not pass'))
    );
  };

  if (dryRun) {
    return blockers.length === 0 || blockers.every(isOperatorDispatchBlocker)
      ? 'awaiting_operator_dispatch'
      : 'no_go/freeze';
  }
  if (blockers.length === 0) {
    return 'pilot_go';
  }
  return blockers.every(isOperatorDispatchBlocker) ? 'awaiting_operator_dispatch' : 'no_go/freeze';
}

function buildDecision(input) {
  const blockers = [];
  const warnings = [];
  const strictLive = !input.dryRun;
  const repoProofOperatorBlocked = repoProofFailuresAreOperatorBlocked(input.preflight.repoProof);

  if (!input.doctor.ok) blockers.push(...(input.doctor.failures || []));
  if (!input.preflight.ok) blockers.push(...(input.preflight.failures || []));
  if (!input.preflight.repoProof?.passed)
    blockers.push('Repo-proof did not pass on the current release SHA.');
  if (
    input.preflight.requestedReleaseSha &&
    input.preflight.requestedReleaseSha !== input.commitSha
  ) {
    blockers.push(
      `Requested release SHA ${input.preflight.requestedReleaseSha} does not match signoff commit ${input.commitSha}.`,
    );
  }
  if (
    input.preflight.repoProof?.commitSha &&
    input.preflight.repoProof.commitSha !== input.commitSha
  ) {
    blockers.push(
      `Repo-proof commit SHA ${input.preflight.repoProof.commitSha} does not match signoff commit ${input.commitSha}.`,
    );
  }
  if (input.preflight.worktree && input.preflight.worktree.clean === false) {
    blockers.push('Worktree was dirty outside the approved release evidence outputs.');
  }
  if (!input.managedRunner.workflowRunId || !input.managedRunner.workflowRunUrl) {
    blockers.push('Managed workflow run metadata is missing.');
  }
  if (input.releaseMetadata.source !== 'managed_runner') {
    blockers.push('Release signoff was not recorded by the managed runner.');
  }
  blockers.push(
    ...listRequiredCommandFailures(input.commands, {
      includeNotRun: input.doctor.ok && input.preflight.ok,
    }),
  );
  if (strictLive) blockers.push(...listManualFailures(input.manualChecks));
  else warnings.push(...listManualFailures(input.manualChecks));

  if (!input.attestation.commitSha || input.attestation.commitSha !== input.commitSha) {
    blockers.push('Attestation commit SHA does not match the signoff commit.');
  }
  if (!input.attestation.apiUrlUsed || input.attestation.apiUrlUsed !== input.preflight.apiUrl) {
    blockers.push('Attestation does not confirm the correct API URL was used.');
  }
  if (!input.attestation.webUrlUsed || input.attestation.webUrlUsed !== input.preflight.webUrl) {
    blockers.push('Attestation does not confirm the correct web URL was used.');
  }
  if (!input.attestation.correctUrlsConfirmed)
    blockers.push('Attestation does not confirm the correct URLs were used.');
  if (!input.attestation.correctLaunchModeConfirmed)
    blockers.push('Attestation does not confirm the intended launch mode.');
  if (!input.attestation.goNoGoCriteriaAcknowledged)
    blockers.push('Attestation does not acknowledge the go / no-go criteria.');
  if (strictLive && input.liveEvidence.attestationSource !== 'backend_capture') {
    blockers.push('Attestation was provided from a file instead of a backend-captured record.');
  } else if (!strictLive && input.liveEvidence.attestationSource !== 'backend_capture') {
    warnings.push('Dry-run is using file-backed attestation evidence.');
  }
  if (strictLive && input.liveEvidence.drillSource !== 'backend_capture') {
    blockers.push('Drill evidence was provided from a file instead of backend-captured records.');
  } else if (!strictLive && input.liveEvidence.drillSource !== 'backend_capture') {
    warnings.push('Dry-run is using file-backed drill evidence.');
  }
  if (!input.liveEvidence.healthCaptureRecordedAt)
    blockers.push('Protected live health capture is missing.');
  if (strictLive) {
    if (input.workerHealth.status === 'red') blockers.push('Protected worker health is red.');
    else if (input.workerHealth.status === 'yellow')
      warnings.push('Protected worker health is yellow.');
    if (input.cronHealth.status === 'red') blockers.push('Protected cron health is red.');
    else if (input.cronHealth.status === 'yellow')
      warnings.push('Protected cron health is yellow.');
    if (input.protectedHealth.readinessStatus === 'red')
      blockers.push('Protected readiness snapshot is red.');
    else if (input.protectedHealth.readinessStatus === 'yellow')
      warnings.push('Protected readiness snapshot is yellow.');
    if (input.healthCapture?.pilotReadiness?.recommendation !== 'pilot_go')
      blockers.push('Protected live health capture does not recommend go.');
    if (input.healthCapture?.pilotReadiness?.freezeRecommended)
      blockers.push('Current watch thresholds recommend freeze instead of activation.');
  } else {
    if (input.workerHealth.status !== 'green')
      warnings.push(`Dry-run protected worker health is ${input.workerHealth.status}.`);
    if (input.cronHealth.status !== 'green')
      warnings.push(`Dry-run protected cron health is ${input.cronHealth.status}.`);
    if (input.protectedHealth.readinessStatus !== 'green')
      warnings.push(
        `Dry-run protected readiness snapshot is ${input.protectedHealth.readinessStatus}.`,
      );
    if (input.healthCapture?.pilotReadiness?.recommendation !== 'pilot_go')
      warnings.push('Dry-run protected live health capture does not recommend go.');
    if (input.healthCapture?.pilotReadiness?.freezeRecommended)
      warnings.push('Dry-run watch thresholds recommend freeze on the safe environment.');
  }
  if (
    input.healthCapture?.backendHealth?.commitSha &&
    input.healthCapture.backendHealth.commitSha !== input.commitSha
  ) {
    blockers.push(
      `Protected live health capture commit SHA ${input.healthCapture.backendHealth.commitSha} does not match ${input.commitSha}.`,
    );
  }
  if (input.drillSummary.missing.length) {
    blockers.push(
      `Required drills are missing completed evidence: ${input.drillSummary.missing.map((key) => drillDefinitions[key]).join(', ')}.`,
    );
  }
  if (input.drillSummary.stale.length) {
    blockers.push(
      `Required drills are outside the ${getRequiredDrillMaxAgeHours()}h recency window: ${input.drillSummary.stale.map((key) => drillDefinitions[key]).join(', ')}.`,
    );
  }
  if (input.drillSummary.items.some((item) => item.commitSha && item.commitSha !== input.commitSha))
    blockers.push('Drill evidence commit SHA does not match the signoff commit.');
  if (input.drillSummary.items.some((item) => item.releaseMetadata?.dryRun !== input.dryRun))
    blockers.push('Drill evidence dry-run metadata does not match the signoff mode.');
  if (input.drillSummary.failed > 0) blockers.push('At least one required drill is marked failed.');
  if (!input.attestationPersist.persisted && input.attestationPersist.attempted)
    blockers.push(`Attestation persistence failed: ${input.attestationPersist.reason}`);
  if (!input.drillPersist.persisted && input.drillPersist.attempted)
    blockers.push(`Drill persistence failed: ${input.drillPersist.failures.join(' ')}`);
  if (!input.signoffPersist.persisted && input.signoffPersist.attempted)
    blockers.push(`Signoff persistence failed: ${input.signoffPersist.reason}`);

  const uniqueBlockers = [...new Set(blockers)];
  const uniqueWarnings = [...new Set(warnings)];
  const recommendation = uniqueBlockers.length
    ? 'no_go'
    : uniqueWarnings.length
      ? 'pilot_go_with_restrictions'
      : 'pilot_go';
  return {
    recommendation,
    blockers: uniqueBlockers,
    warnings: uniqueWarnings,
    authoritativeOutcome: determineAuthoritativeOutcome({
      dryRun: input.dryRun,
      blockers: uniqueBlockers,
      repoProofOperatorBlocked,
    }),
  };
}

function buildBlockerLedger(blockers, context) {
  return blockers.map((blocker) => {
    const lower = blocker.toLowerCase();
    if (lower.includes('node.js') || lower.includes('npm version')) {
      return {
        blocker,
        owner: 'release operator',
        severity: 'critical',
        evidence: [
          `node=${context.preflight.toolchain?.actualNode || 'unknown'}`,
          `npm=${context.preflight.toolchain?.actualNpm || 'unknown'}`,
        ],
        nextAction:
          'Re-run the managed release lane on the supported Node 20.19.x / npm 10.x toolchain.',
      };
    }
    if (
      lower.includes('repo-proof') ||
      lower.includes('worktree') ||
      lower.includes('release sha')
    ) {
      return {
        blocker,
        owner: 'release operator',
        severity: 'critical',
        evidence: [
          context.preflight.repoProof?.artifactPath ||
            'docs/release-signoff/<date>-phase-2-10-repo-proof.json',
        ],
        nextAction:
          'Run npm run release:repo-proof on the intended release commit from a clean managed-runner worktree.',
      };
    }
    if (lower.includes('attestation') || lower.includes('manual')) {
      return {
        blocker,
        owner: 'launch operator',
        severity: 'critical',
        evidence: ['Named operator / approver attestation captured in /admin/ops'],
        nextAction:
          'Capture or correct the attestation in /admin/ops, then dispatch the managed workflow again.',
      };
    }
    if (lower.includes('drill')) {
      return {
        blocker,
        owner: 'launch operator',
        severity: 'critical',
        evidence: ['Backend drill records or approved dry-run input JSON'],
        nextAction:
          'Record or refresh the required drills so they match the target commit and environment.',
      };
    }
    if (
      lower.includes('health capture') ||
      lower.includes('worker') ||
      lower.includes('cron') ||
      lower.includes('readiness')
    ) {
      return {
        blocker,
        owner: 'launch operator',
        severity: 'critical',
        evidence: ['Protected /api/admin/pilot/health snapshot and release health capture'],
        nextAction:
          'Capture fresh protected health from the managed runner and resolve any red readiness conditions.',
      };
    }
    if (
      lower.includes('managed workflow') ||
      lower.includes('authorization') ||
      lower.includes('admin token')
    ) {
      return {
        blocker,
        owner: 'release operator',
        severity: 'critical',
        evidence: ['Managed runner workflow metadata and protected environment secrets'],
        nextAction:
          'Restore the protected workflow token/approval path, then dispatch the managed runner again.',
      };
    }
    if (lower.includes('required command')) {
      return {
        blocker,
        owner: 'release operator',
        severity: 'critical',
        evidence: ['Managed runner live command output in the release artifact'],
        nextAction:
          'Fix the failing verification command and rerun the official release lane from repo-proof onward.',
      };
    }
    if (
      lower.includes('signoff persistence') ||
      lower.includes('attestation persistence') ||
      lower.includes('drill persistence')
    ) {
      return {
        blocker,
        owner: 'backend admin',
        severity: 'high',
        evidence: ['Managed runner persistence result in the Phase 2.10 artifact'],
        nextAction:
          'Restore admin write access or token validity, then rerun the affected managed-runner step.',
      };
    }
    return {
      blocker,
      owner: 'release operator',
      severity: 'critical',
      evidence: ['Phase 2.10 managed runner signoff artifact'],
      nextAction: 'Resolve the blocker and rerun the managed release lane.',
    };
  });
}

function buildMarkdown(artifact) {
  const signoff = artifact.signoff;
  const blockerLines = artifact.decision.blockerLedger.length
    ? artifact.decision.blockerLedger
        .map(
          (item) =>
            `- ${item.blocker}\n  owner: ${item.owner} · severity: ${item.severity} · evidence: ${item.evidence.join(', ')} · next: ${item.nextAction}`,
        )
        .join('\n')
    : '- none';
  const repoProofLines = artifact.repoProof.commands
    .map((command) => `- ${command.name}: ${command.status}`)
    .join('\n');
  const liveCommandLines = artifact.liveCommands
    .map((command) => `- ${command.name}: ${command.status}`)
    .join('\n');
  const persistedLines = [
    `- repo-proof artifact: ${artifact.repoProof.artifactPath}`,
    `- phase artifact markdown: ${path.relative(cwd, markdownOutputFile).replace(/\\/g, '/')}`,
    `- phase artifact json: ${path.relative(cwd, jsonOutputFile).replace(/\\/g, '/')}`,
    `- backend attestation: ${artifact.persistence.attestation.persisted ? 'yes' : 'no'}`,
    `- backend drills: ${artifact.persistence.drills.persisted ? 'yes' : 'no'}`,
    `- backend signoff: ${artifact.persistence.signoff.persisted ? 'yes' : 'no'}`,
  ].join('\n');

  return `# Release Sign-Off Record (${artifact.generatedAt.slice(0, 10)})

## Phase

- Phase: ${PHASE_LABEL} managed release execution + authoritative go/freeze
- Run mode: ${artifact.runMode}
- Launch state: ${artifact.launchState}
- Authoritative outcome: ${artifact.decision.authoritativeOutcome}
- Recommendation: ${artifact.decision.recommendation}
- Commit: ${artifact.commitSha}
- Environment: ${signoff.environmentLabel} (${signoff.environmentTag || 'unknown'})
- Runner: ${signoff.managedRunner?.runnerType || 'local'}${signoff.managedRunner?.workflowRunUrl ? ` · ${signoff.managedRunner.workflowRunUrl}` : ''}

## Doctor

- Passed: ${artifact.doctor?.ok ? 'yes' : 'no'}
- Checked at: ${artifact.doctor?.checkedAt || 'n/a'}

## Repo-Proof

- Passed: ${artifact.repoProof.passed ? 'yes' : 'no'}
- Recorded at: ${artifact.repoProof.recordedAt || 'n/a'}
- Requested release SHA: ${artifact.repoProof.requestedReleaseSha || 'n/a'}
- Toolchain: node ${artifact.repoProof.toolchain.actualNode || 'unknown'} / npm ${artifact.repoProof.toolchain.actualNpm || 'unknown'}
- Artifact: ${artifact.repoProof.artifactPath}

${repoProofLines || '- no commands recorded'}

## Preflight

- Passed: ${artifact.preflight.ok ? 'yes' : 'no'}
- Expected launch mode: ${signoff.preflight.expectedLaunchMode}
- Required environment: ${signoff.preflight.requiredEnvironment.join(', ') || 'none recorded'}
- Worktree clean: ${signoff.preflight.worktree?.clean ? 'yes' : 'no'}
- Preflight summary: ${artifact.preflight.summary || 'n/a'}

## Live Lane

${liveCommandLines || '- no live commands recorded'}

## Evidence Persisted

${persistedLines}

## First Cohort

- Activated: ${artifact.activation.activated ? 'yes' : 'no'}
- Watch started: ${artifact.watch.started ? 'yes' : 'no'}
- Required checkpoints: ${artifact.watch.requiredCheckpoints.join(', ')}

## Blocker Ledger

${blockerLines}

## Human Follow-Up

${artifact.humanFollowUp.length ? artifact.humanFollowUp.map((item) => `- ${item}`).join('\n') : '- none'}
`;
}

function buildFallbackPreflight(run, commitSha, dryRun) {
  return {
    ok: false,
    failures: Array.isArray(run.parsed?.failures)
      ? run.parsed.failures
      : ['Preflight did not produce a valid result.'],
    warnings: [],
    summary: Array.isArray(run.parsed?.failures)
      ? run.parsed.failures.join(' ')
      : 'Preflight failed.',
    commitSha,
    requestedReleaseSha: readString(process.env.RELEASE_SIGNOFF_REQUESTED_SHA),
    runMode: dryRun ? 'dry_run' : 'live',
    dryRun,
    executedAt: new Date().toISOString(),
    environmentLabel: 'unknown',
    environmentTag: 'unknown',
    expectedLaunchMode: 'unknown',
    requiredEnvironment: [],
    safeLiveTestingConfirmed: false,
    safeDatabaseConfirmed: false,
    toolchain: run.parsed?.toolchain || {
      requiredNode: null,
      requiredNpm: null,
      actualNode: process.version.replace(/^v/, ''),
      actualNpm: null,
    },
    worktree: run.parsed?.worktree || {
      clean: false,
      dirtyPaths: [],
      allowedDirtyPaths: [],
      unauthorizedDirtyPaths: [],
    },
    repoProof: run.parsed?.repoProof || {
      command: 'npm run release:repo-proof',
      artifactPath: path.relative(cwd, repoProofOutputFile).replace(/\\/g, '/'),
      commitSha: null,
      recordedAt: null,
      passed: false,
      commands: [],
    },
    adminAuth: run.parsed?.adminAuth || {
      ok: false,
      failures: ['Admin auth check did not run.'],
      warnings: [],
      checklist: [],
      endpoints: [],
    },
    attestationSource: 'backend_capture',
    drillSource: 'backend_capture',
    attestationCapture: null,
    drills: [],
    regionKey: 'unknown',
    apiUrl: (process.env.VERAMI_API_URL || 'https://duet-concierge.onrender.com').replace(
      /\/+$/,
      '',
    ),
    webUrl: (process.env.VERAMI_WEB_URL || 'https://verami-intake-web-node.onrender.com').replace(
      /\/+$/,
      '',
    ),
  };
}

async function main() {
  const generatedAt = new Date().toISOString();
  const commitSha = getCommitSha();
  const dryRun = readBooleanFlag(process.env.RELEASE_SIGNOFF_DRY_RUN);
  const runMode = dryRun ? 'dry_run' : 'live';
  const managedRunner = buildManagedRunnerMetadata(dryRun);
  const doctorRun = runJsonScript('doctor.cjs');
  const doctor =
    doctorRun.parsed && typeof doctorRun.parsed === 'object' && 'ok' in doctorRun.parsed
      ? doctorRun.parsed
      : {
          ok: false,
          checkedAt: generatedAt,
          failures: Array.isArray(doctorRun.parsed?.failures)
            ? doctorRun.parsed.failures
            : ['Doctor failed.'],
          warnings: [],
          adminAuth: {
            ok: false,
            failures: ['Doctor failed.'],
            warnings: [],
            checklist: [],
            endpoints: [],
          },
        };
  runJsonScript('repo-proof.cjs');
  const preflightRun = runJsonScript('preflight.cjs');
  const preflight =
    preflightRun.parsed && typeof preflightRun.parsed === 'object' && 'ok' in preflightRun.parsed
      ? preflightRun.parsed
      : buildFallbackPreflight(preflightRun, commitSha, dryRun);
  const recordedAt = new Date().toISOString();
  const attestationCapture = preflight.attestationCapture;
  const attestation =
    attestationCapture?.attestation ?? getDefaultAttestation(preflight, commitSha, recordedAt);
  const manualChecks = attestationCapture?.manualChecks ?? getDefaultManualChecks();
  const releaseMetadata = buildReleaseMetadata({
    preflight,
    attestation,
    commitSha,
    recordedAt,
    dryRun,
    managedRunner,
  });
  const defaultProtectedHealth = getDefaultProtectedHealth(preflight.failures);
  const preflightDrillItems = attachReleaseMetadataToDrills(preflight.drills, releaseMetadata);
  const defaultDrills = getDefaultRequiredDrills(preflightDrillItems, recordedAt);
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
    [...(doctor.failures || []), ...(preflight.failures || [])].join(' ') ||
    'Doctor or preflight failed before the live command lane started.';
  let commands = liveCommandSpecs.map((command) => notRunCommand(command, blockedReason));
  let attestationPersist = {
    persisted: false,
    attempted: false,
    source: preflight.attestationSource,
    item: attachReleaseMetadataToAttestation(attestationCapture, releaseMetadata),
    reason: 'Not attempted because doctor or preflight failed.',
  };
  let drillPersist = {
    persisted: false,
    attempted: false,
    source: preflight.drillSource,
    failures:
      doctor.ok && preflight.ok ? [] : ['Not attempted because doctor or preflight failed.'],
    items: preflightDrillItems,
  };
  let healthCapture = null;
  let drillSummary = defaultDrills;
  let protectedHealth = defaultProtectedHealth;
  let workerHealth = defaultWorkerHealth;
  let cronHealth = defaultCronHealth;
  let signoffPersist = {
    persisted: false,
    attempted: false,
    reason: 'Not attempted because doctor or preflight failed.',
    item: null,
  };

  if (doctor.ok && preflight.ok) {
    commands = liveCommandSpecs.map(runCommand);
    attestationPersist = await persistAttestation(
      preflight.apiUrl,
      process.env.RELEASE_SIGNOFF_ADMIN_TOKEN,
      preflight,
      releaseMetadata,
    );
    drillPersist = await persistDrills(
      preflight.apiUrl,
      process.env.RELEASE_SIGNOFF_ADMIN_TOKEN,
      preflight,
      releaseMetadata,
    );
    healthCapture = await captureProtectedHealth(
      preflight.apiUrl,
      process.env.RELEASE_SIGNOFF_ADMIN_TOKEN,
      preflight,
      releaseMetadata,
      recordedAt,
    );
    drillSummary = summarizeDrills(drillPersist.items, recordedAt);
    protectedHealth = healthCapture?.protectedHealth ?? defaultProtectedHealth;
    workerHealth = healthCapture ? buildWorkerHealth(healthCapture) : defaultWorkerHealth;
    cronHealth = healthCapture ? buildCronHealth(healthCapture) : defaultCronHealth;
  }

  const liveEvidence = {
    attestationSource: preflight.attestationSource || 'backend_capture',
    attestationRecordedAt:
      attestationPersist.item?.recordedAt || attestationCapture?.recordedAt || null,
    healthCaptureRecordedAt: healthCapture?.capturedAt || null,
    healthCaptureFreshUntil:
      healthCapture?.capturedAt && healthCapture?.freshnessWindowMinutes
        ? new Date(
            new Date(healthCapture.capturedAt).getTime() +
              healthCapture.freshnessWindowMinutes * 60 * 1000,
          ).toISOString()
        : null,
    healthCaptureActor: releaseMetadata.operatorName,
    healthCaptureEnvironmentTag: healthCapture?.environmentTag || null,
    drillSource: preflight.drillSource || 'backend_capture',
    requiredDrillMaxAgeHours: getRequiredDrillMaxAgeHours(),
    bundleJsonPath: path.relative(cwd, jsonOutputFile).replace(/\\/g, '/'),
  };

  const payload = {
    schemaVersion: PHASE_SCHEMA_VERSION,
    reviewer:
      process.env.RELEASE_SIGNOFF_REVIEWER ||
      attestation.approverName ||
      process.env.USERNAME ||
      'unknown',
    environmentLabel: preflight.environmentLabel || 'unknown',
    environmentTag: preflight.environmentTag || 'unknown',
    commitSha,
    apiUrl: preflight.apiUrl,
    webUrl: preflight.webUrl,
    migrationVersion:
      process.env.RELEASE_SIGNOFF_MIGRATION_VERSION ||
      preflight.pilotHealth?.item?.operations?.smoke?.latest?.migrationVersion ||
      'unknown',
    attestation,
    workerHealth,
    cronHealth,
    protectedHealth,
    commands,
    manualChecks,
    requiredDrills: drillSummary,
    preflight: {
      executedAt: preflight.executedAt || generatedAt,
      environmentTag: preflight.environmentTag || 'unknown',
      expectedLaunchMode: preflight.expectedLaunchMode || 'unknown',
      safeLiveTestingConfirmed: Boolean(preflight.safeLiveTestingConfirmed),
      safeDatabaseConfirmed: Boolean(preflight.safeDatabaseConfirmed),
      requiredEnvironment: Array.isArray(preflight.requiredEnvironment)
        ? preflight.requiredEnvironment
        : [],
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
        command: 'npm run release:repo-proof',
        artifactPath: path.relative(cwd, repoProofOutputFile).replace(/\\/g, '/'),
        commitSha: null,
        recordedAt: null,
        passed: false,
        commands: [],
      },
    },
    recommendation: 'no_go',
    authoritativeOutcome: 'no_go/freeze',
    summary: null,
    liveEvidence,
    releaseMetadata,
    managedRunner,
    recordedAt,
  };

  let decision = buildDecision({
    dryRun,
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
    managedRunner,
    releaseMetadata,
    attestationPersist,
    drillPersist,
    signoffPersist,
  });
  payload.recommendation = decision.recommendation;
  payload.authoritativeOutcome = decision.authoritativeOutcome;
  payload.summary =
    decision.blockers.join(' ') ||
    decision.warnings.join(' ') ||
    'All required release evidence is present.';

  if (doctor.ok && preflight.ok) {
    signoffPersist = await persistSignoff(
      preflight.apiUrl,
      process.env.RELEASE_SIGNOFF_ADMIN_TOKEN,
      payload,
    );
    decision = buildDecision({
      dryRun,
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
      managedRunner,
      releaseMetadata,
      attestationPersist,
      drillPersist,
      signoffPersist,
    });
    payload.recommendation = decision.recommendation;
    payload.authoritativeOutcome = decision.authoritativeOutcome;
    payload.summary =
      decision.blockers.join(' ') ||
      decision.warnings.join(' ') ||
      'All required release evidence is present.';
  }

  let evidenceBundle = null;
  if (doctor.ok && preflight.ok) {
    try {
      evidenceBundle =
        (
          await getJson(
            `${preflight.apiUrl}/api/admin/release/evidence`,
            process.env.RELEASE_SIGNOFF_ADMIN_TOKEN,
          )
        ).item ?? null;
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
      activationGate: { allowed: false, blockers: [...decision.blockers] },
    };
  }

  const artifact = {
    generatedAt,
    phase: PHASE_LABEL,
    runMode,
    dryRun,
    doctor,
    commitSha,
    launchState: decision.authoritativeOutcome.toUpperCase(),
    repoProof: {
      passed: Boolean(preflight.repoProof?.passed),
      recordedAt: preflight.repoProof?.recordedAt || null,
      commitSha: preflight.repoProof?.commitSha || null,
      requestedReleaseSha:
        preflight.requestedReleaseSha || readString(process.env.RELEASE_SIGNOFF_REQUESTED_SHA),
      artifactPath:
        preflight.repoProof?.artifactPath ||
        path.relative(cwd, repoProofOutputFile).replace(/\\/g, '/'),
      toolchain: payload.preflight.toolchain,
      commands: Array.isArray(preflight.repoProof?.commands) ? preflight.repoProof.commands : [],
    },
    preflight,
    liveCommands: commands,
    signoff: payload,
    persistence: { attestation: attestationPersist, drills: drillPersist, signoff: signoffPersist },
    decision: {
      recommendation: decision.recommendation,
      authoritativeOutcome: decision.authoritativeOutcome,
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
    watch: { started: false, requiredCheckpoints: ['T+1h', 'T+6h', 'T+24h', 'T+48h', 'T+72h'] },
    evidenceBundle,
    humanFollowUp:
      decision.authoritativeOutcome === 'pilot_go'
        ? [
            'Run npm run release:activate:first-cohort with the explicit activation confirmation in the protected environment.',
            'Begin the 72-hour watch and record T+1h, T+6h, T+24h, T+48h, and T+72h checkpoints.',
          ]
        : decision.authoritativeOutcome === 'awaiting_operator_dispatch'
          ? [
              'Capture or confirm the named operator / approver evidence required for a real live dispatch.',
              'Dispatch .github/workflows/release-go-no-go.yml with dry_run=false against the intended release SHA.',
              'Only activate the first cohort after the managed runner persists a real pilot_go outcome.',
            ]
          : [
              'Resolve the first blocker in the ledger, then rerun the managed release workflow from repo-proof onward.',
              'If the blocker is operational, capture fresh attestation, drills, and protected health on the same release commit before rerunning.',
              'Keep first-cohort activation blocked until the managed runner persists a real pilot_go outcome.',
            ],
  };

  const markdown = buildMarkdown(artifact);
  fs.mkdirSync(path.dirname(markdownOutputFile), { recursive: true });
  fs.writeFileSync(markdownOutputFile, markdown);
  writeJsonFile(jsonOutputFile, artifact);

  console.log(`[release-signoff] wrote ${markdownOutputFile}`);
  console.log(`[release-signoff] wrote ${jsonOutputFile}`);
  console.log(`[release-signoff] recommendation=${payload.recommendation}`);
  console.log(`[release-signoff] authoritativeOutcome=${payload.authoritativeOutcome}`);

  if (payload.authoritativeOutcome !== 'pilot_go') process.exit(1);
}

main().catch((error) => {
  console.error('[release-signoff] FAIL');
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
