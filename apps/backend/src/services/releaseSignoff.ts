import { Prisma } from '../prismaClient';

import { prisma } from '../db/prisma';

export type ReleaseCheckStatus = 'passed' | 'failed' | 'skipped' | 'not_run';
export type ReleaseRecommendation = 'pilot_go' | 'pilot_go_with_restrictions' | 'no_go';
export type ReleaseHealthStatus = 'green' | 'yellow' | 'red';
export type PilotDrillStatus = 'completed' | 'failed' | 'pending';
export type ReleaseEvidenceSource = 'backend_capture' | 'file';
export type ReleaseRecordSource = 'managed_runner' | 'admin_ui' | 'unknown';
export type ReleaseAuthoritativeOutcome =
  | 'pilot_go'
  | 'no_go/freeze'
  | 'awaiting_operator_dispatch';
export type ReleaseCohortEventType = 'activation' | 'freeze';

export const releaseManualCheckDefinitions = {
  memberLoginLaunchGate: 'Member login + launch gate',
  inviteWaitlistPath: 'Invite and waitlist path',
  verificationStatusSurface: 'Verification status surface',
  privacyExport: 'Privacy export surface',
  privacyDeletion: 'Privacy deletion surface',
  reportToModerationCase: 'Report submission -> moderation case creation',
  adminOpsVisibility: 'Admin ops visibility',
  workerCronHealthVisibility: 'Worker / cron health visibility',
  launchModeAuditTrail: 'Launch mode visibility and audit trail',
} as const;

export type ReleaseManualCheckKey = keyof typeof releaseManualCheckDefinitions;

export const requiredPilotDrillDefinitions = {
  verification_vendor_outage: 'Verification vendor outage',
  report_spike: 'Report spike',
  waitlist_only_mode: 'Waitlist-only mode',
  worker_cron_stopped: 'Worker / cron stopped',
} as const;

export const optionalPilotDrillDefinitions = {
  mistaken_invite_flood: 'Mistaken invite flood',
  purge_backlog: 'Purge backlog',
} as const;

export const allPilotDrillDefinitions = {
  ...requiredPilotDrillDefinitions,
  ...optionalPilotDrillDefinitions,
} as const;

export type PilotDrillKey = keyof typeof allPilotDrillDefinitions;
export type RequiredPilotDrillKey = keyof typeof requiredPilotDrillDefinitions;

export type ReleaseCommandResult = {
  name: string;
  status: ReleaseCheckStatus;
  output: string | null;
  required: boolean;
};

export type ReleaseManualCheck = {
  status: ReleaseCheckStatus;
  notes: string | null;
  evidenceLinks: string[];
};

export type ReleaseManualCheckMap = Record<ReleaseManualCheckKey, ReleaseManualCheck>;

export type ReleaseAttestationRecord = {
  operatorName: string;
  operatorRole: string | null;
  approverName: string;
  approverRole: string | null;
  commitSha: string;
  apiUrlUsed: string | null;
  webUrlUsed: string | null;
  startedAt: string;
  endedAt: string;
  correctUrlsConfirmed: boolean;
  correctLaunchModeConfirmed: boolean;
  goNoGoCriteriaAcknowledged: boolean;
  expectedLaunchMode: string;
  observedLaunchMode: string | null;
  notes: string | null;
  evidenceLinks: string[];
};

export type ReleaseEvidenceMetadata = {
  releaseSha: string;
  environmentLabel: string;
  expectedLaunchMode: string;
  workflowRunId: string | null;
  workflowRunUrl: string | null;
  operatorName: string | null;
  approverName: string | null;
  recordedAt: string;
  dryRun: boolean;
  source: ReleaseRecordSource;
};

export type ReleaseAttestationCaptureRecord = {
  schemaVersion: 'phase_2_7_attestation' | 'phase_2_9_attestation' | 'phase_2_10_attestation';
  environmentLabel: string;
  environmentTag: string;
  recordedAt: string;
  attestation: ReleaseAttestationRecord;
  manualChecks: ReleaseManualCheckMap;
  releaseMetadata: ReleaseEvidenceMetadata | null;
};

export type ReleaseProtectedWorkerHealth = {
  status: ReleaseHealthStatus;
  notes: string | null;
  summary: string | null;
  lastHeartbeatAt: string | null;
  lastProcessedJobAt: string | null;
  backlogCount: number;
  failedCount: number;
  oldestBacklogAgeMinutes: number | null;
};

export type ReleaseProtectedCronTask = {
  key: string;
  label: string;
  status: ReleaseHealthStatus;
  lastSuccessAt: string | null;
  lastAttemptAt: string | null;
  backlogCount: number;
  errorCount: number;
  staleMinutes: number | null;
  summary: string | null;
};

export type ReleaseProtectedHealthSnapshot = {
  readinessStatus: ReleaseHealthStatus;
  readinessRecommendation: ReleaseRecommendation;
  readinessReasons: string[];
  worker: ReleaseProtectedWorkerHealth;
  cron: {
    status: ReleaseHealthStatus;
    notes: string | null;
    summary: string | null;
    tasks: ReleaseProtectedCronTask[];
  };
};

export type ReleaseHealthCaptureRecord = {
  schemaVersion:
    | 'phase_2_7_health_capture'
    | 'phase_2_9_health_capture'
    | 'phase_2_10_health_capture';
  environmentLabel: string;
  environmentTag: string;
  regionKey: string;
  capturedAt: string;
  freshnessWindowMinutes: number;
  backendHealth: {
    ok: boolean;
    service: string;
    readiness: boolean;
    commitSha: string | null;
    checkedAt: string;
  };
  protectedHealth: ReleaseProtectedHealthSnapshot;
  pilotReadiness: {
    status: ReleaseHealthStatus;
    recommendation: ReleaseRecommendation;
    reasons: string[];
    effectiveMode: string;
    effectiveLabel: string;
    workerStatus: string;
    cronStatus: string;
    workerBacklogCount: number;
    cronTaskCount: number;
    moderationOpenCases: number;
    reportsEscalated24h: number;
    privacyBacklogCount: number;
    watchWindow: string;
    freezeRecommended: boolean;
  };
  notes: string | null;
  releaseMetadata: ReleaseEvidenceMetadata | null;
};

export type PilotDrillRecord = {
  drillKey: PilotDrillKey;
  status: PilotDrillStatus;
  environmentLabel: string;
  environmentTag: string;
  commitSha: string;
  operatorName: string;
  reviewerName: string;
  startedAt: string | null;
  completedAt: string | null;
  triggerMethod: string;
  observedState: string;
  actionTaken: string;
  recoveryConfirmed: string;
  evidenceLinks: string[];
  followUpNotes: string | null;
  recordedAt: string;
  releaseMetadata: ReleaseEvidenceMetadata | null;
};

export type PilotDrillSummary = {
  totalRequired: number;
  completed: number;
  failed: number;
  missing: RequiredPilotDrillKey[];
  stale: RequiredPilotDrillKey[];
  items: PilotDrillRecord[];
};

export type ReleasePreflightRecord = {
  executedAt: string;
  environmentTag: string;
  expectedLaunchMode: string;
  safeLiveTestingConfirmed: boolean;
  safeDatabaseConfirmed: boolean;
  requiredEnvironment: string[];
  warnings: string[];
  toolchain: {
    requiredNode: string | null;
    requiredNpm: string | null;
    actualNode: string | null;
    actualNpm: string | null;
  };
  worktree?: {
    clean: boolean;
    dirtyPaths: string[];
    allowedDirtyPaths: string[];
    unauthorizedDirtyPaths: string[];
  };
  repoProof?: {
    command: string;
    artifactPath: string | null;
    commitSha: string | null;
    recordedAt: string | null;
    passed: boolean;
    commands: ReleaseCommandResult[];
  };
};

export type ReleaseLiveEvidence = {
  attestationSource: ReleaseEvidenceSource;
  attestationRecordedAt: string | null;
  healthCaptureRecordedAt: string | null;
  healthCaptureFreshUntil: string | null;
  healthCaptureActor: string | null;
  healthCaptureEnvironmentTag: string | null;
  drillSource: ReleaseEvidenceSource;
  requiredDrillMaxAgeHours: number;
  bundleJsonPath: string | null;
};

export type ReleaseManagedRunnerRecord = {
  runnerType: 'managed' | 'local';
  environmentName: string | null;
  workflowName: string | null;
  workflowRunId: string | null;
  workflowRunAttempt: string | null;
  workflowRunUrl: string | null;
};

export type ReleaseSignoffRecord = {
  schemaVersion: 'phase_2_6' | 'phase_2_7' | 'phase_2_8' | 'phase_2_9' | 'phase_2_10';
  reviewer: string;
  environmentLabel: string;
  environmentTag: string | null;
  commitSha: string;
  apiUrl: string;
  webUrl: string;
  migrationVersion: string;
  attestation: ReleaseAttestationRecord;
  workerHealth: {
    status: ReleaseHealthStatus;
    notes: string | null;
    lastHeartbeatAt: string | null;
    lastProcessedJobAt: string | null;
    backlogCount: number;
    failedCount: number;
  };
  cronHealth: {
    status: ReleaseHealthStatus;
    notes: string | null;
    staleTaskCount: number;
    taskCount: number;
  };
  protectedHealth: ReleaseProtectedHealthSnapshot;
  commands: ReleaseCommandResult[];
  manualChecks: ReleaseManualCheckMap;
  requiredDrills: PilotDrillSummary;
  preflight: ReleasePreflightRecord;
  recommendation: ReleaseRecommendation;
  summary: string | null;
  liveEvidence: ReleaseLiveEvidence | null;
  managedRunner: ReleaseManagedRunnerRecord | null;
  releaseMetadata: ReleaseEvidenceMetadata | null;
  authoritativeOutcome: ReleaseAuthoritativeOutcome;
  recordedAt: string;
};

export type ReleaseCohortEventRecord = {
  schemaVersion: 'phase_2_7_cohort_event' | 'phase_2_9_cohort_event' | 'phase_2_10_cohort_event';
  eventType: ReleaseCohortEventType;
  environmentLabel: string;
  regionKey: string;
  effectiveModeBefore: string;
  effectiveModeAfter: string;
  cohortSizeCap: number | null;
  confirmationToken: string;
  reason: string | null;
  linkedSignoffCommitSha: string | null;
  linkedSignoffRecordedAt: string | null;
  linkedHealthCaptureAt: string | null;
  recordedAt: string;
  releaseMetadata: ReleaseEvidenceMetadata | null;
};

export type ReleaseCohortActivationGate = {
  allowed: boolean;
  blockers: string[];
  staleAfterHours: number;
  healthFreshnessMinutes: number;
  requiredDrillMaxAgeHours: number;
  latestSignoff: ReleaseSignoffRecord | null;
  latestHealthCapture: ReleaseHealthCaptureRecord | null;
  drillSummary: PilotDrillSummary;
};

export type ReleaseLaunchPosture = {
  status: 'pilot_go' | 'no_go' | 'freeze' | 'stale' | 'unknown' | 'awaiting_operator_dispatch';
  reason: string | null;
  commitSha: string | null;
  environmentLabel: string | null;
  environmentTag: string | null;
  expectedLaunchMode: string | null;
  latestRecordedAt: string | null;
  eligibleForActivation: boolean;
  authoritativeOutcome: ReleaseAuthoritativeOutcome | null;
  dryRun: boolean;
  source: ReleaseRecordSource | null;
  workflowRunUrl: string | null;
};

export type ReleaseEvidenceBundle = {
  generatedAt: string;
  latestSignoff: ReleaseSignoffRecord | null;
  latestAttestation: ReleaseAttestationCaptureRecord | null;
  latestHealthCapture: ReleaseHealthCaptureRecord | null;
  drillSummary: PilotDrillSummary;
  latestActivation: ReleaseCohortEventRecord | null;
  latestFreeze: ReleaseCohortEventRecord | null;
  launchPosture: ReleaseLaunchPosture;
  activationGate: ReleaseCohortActivationGate;
  decisionSummaryMarkdown: string;
  blockerLedger: string[];
};

const DEFAULT_RECORD_DATE = new Date(0).toISOString();
const requiredManualCheckKeys = Object.keys(
  releaseManualCheckDefinitions,
) as ReleaseManualCheckKey[];
const requiredPilotDrillKeys = Object.keys(
  requiredPilotDrillDefinitions,
) as RequiredPilotDrillKey[];
const allPilotDrillKeys = Object.keys(allPilotDrillDefinitions) as PilotDrillKey[];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isRequiredPilotDrillKey(value: PilotDrillKey): value is RequiredPilotDrillKey {
  return Object.prototype.hasOwnProperty.call(requiredPilotDrillDefinitions, value);
}

function emptyPilotDrillSummary(): PilotDrillSummary {
  return {
    totalRequired: requiredPilotDrillKeys.length,
    completed: 0,
    failed: 0,
    missing: [...requiredPilotDrillKeys],
    stale: [],
    items: [],
  };
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length ? value.trim() : null;
}

function isMissingAdminAuditStorageError(error: unknown): boolean {
  if (!isRecord(error)) {
    return false;
  }
  return error.code === 'P2021' || error.code === 'P2022';
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.map(readString).filter((item): item is string => item != null);
}

function readBoolean(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function readNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function readCheckStatus(value: unknown): ReleaseCheckStatus {
  return value === 'passed' || value === 'failed' || value === 'skipped' || value === 'not_run'
    ? value
    : 'not_run';
}

function readRecommendation(value: unknown): ReleaseRecommendation {
  return value === 'pilot_go' || value === 'pilot_go_with_restrictions' || value === 'no_go'
    ? value
    : 'no_go';
}

function readHealthStatus(value: unknown): ReleaseHealthStatus {
  if (value === 'green' || value === 'yellow' || value === 'red') {
    return value;
  }
  if (value === 'healthy') {
    return 'green';
  }
  if (value === 'watch') {
    return 'yellow';
  }
  if (value === 'alert') {
    return 'red';
  }
  return 'red';
}

function readPilotDrillStatus(value: unknown): PilotDrillStatus {
  return value === 'completed' || value === 'failed' || value === 'pending' ? value : 'pending';
}

function readEvidenceSource(
  value: unknown,
  fallback: ReleaseEvidenceSource,
): ReleaseEvidenceSource {
  return value === 'backend_capture' || value === 'file' ? value : fallback;
}

function readRecordSource(
  value: unknown,
  fallback: ReleaseRecordSource = 'unknown',
): ReleaseRecordSource {
  return value === 'managed_runner' || value === 'admin_ui' || value === 'unknown'
    ? value
    : fallback;
}

function inferAuthoritativeOutcome(
  recommendation: ReleaseRecommendation,
  dryRun: boolean,
): ReleaseAuthoritativeOutcome {
  if (dryRun) {
    return 'awaiting_operator_dispatch';
  }
  return recommendation === 'pilot_go' ? 'pilot_go' : 'no_go/freeze';
}

function readAuthoritativeOutcome(
  value: unknown,
  fallback: { recommendation: ReleaseRecommendation; dryRun: boolean },
): ReleaseAuthoritativeOutcome {
  return value === 'pilot_go' || value === 'no_go/freeze' || value === 'awaiting_operator_dispatch'
    ? value
    : inferAuthoritativeOutcome(fallback.recommendation, fallback.dryRun);
}

function readCohortEventType(value: unknown): ReleaseCohortEventType {
  return value === 'activation' || value === 'freeze' ? value : 'freeze';
}

function readReleaseMetadata(
  value: unknown,
  fallback: Partial<ReleaseEvidenceMetadata> = {},
): ReleaseEvidenceMetadata | null {
  const hasFallback = Object.values(fallback).some((item) => item != null);
  if (!isRecord(value) && !hasFallback) {
    return null;
  }

  const record = isRecord(value) ? value : {};
  return {
    releaseSha: readString(record.releaseSha) ?? fallback.releaseSha ?? 'unknown',
    environmentLabel: readString(record.environmentLabel) ?? fallback.environmentLabel ?? 'unknown',
    expectedLaunchMode:
      readString(record.expectedLaunchMode) ?? fallback.expectedLaunchMode ?? 'unknown',
    workflowRunId: readString(record.workflowRunId) ?? fallback.workflowRunId ?? null,
    workflowRunUrl: readString(record.workflowRunUrl) ?? fallback.workflowRunUrl ?? null,
    operatorName: readString(record.operatorName) ?? fallback.operatorName ?? null,
    approverName: readString(record.approverName) ?? fallback.approverName ?? null,
    recordedAt: readString(record.recordedAt) ?? fallback.recordedAt ?? DEFAULT_RECORD_DATE,
    dryRun: typeof record.dryRun === 'boolean' ? record.dryRun : (fallback.dryRun ?? false),
    source: readRecordSource(record.source, fallback.source ?? 'unknown'),
  };
}

function defaultManualCheck(): ReleaseManualCheck {
  return {
    status: 'not_run',
    notes: null,
    evidenceLinks: [],
  };
}

function defaultManualChecks(): ReleaseManualCheckMap {
  return requiredManualCheckKeys.reduce((acc, key) => {
    acc[key] = defaultManualCheck();
    return acc;
  }, {} as ReleaseManualCheckMap);
}

function readManualCheck(value: unknown): ReleaseManualCheck {
  if (!isRecord(value)) {
    return {
      status: readCheckStatus(value),
      notes: null,
      evidenceLinks: [],
    };
  }

  return {
    status: readCheckStatus(value.status),
    notes: readString(value.notes),
    evidenceLinks: readStringArray(value.evidenceLinks),
  };
}

function readManualChecks(value: unknown): ReleaseManualCheckMap {
  const record = isRecord(value) ? value : {};
  const parsed = defaultManualChecks();
  for (const key of requiredManualCheckKeys) {
    parsed[key] = readManualCheck(record[key]);
  }
  return parsed;
}

function readCommands(value: unknown): ReleaseCommandResult[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((item): item is Record<string, unknown> => isRecord(item))
    .map((item) => ({
      name: readString(item.name) ?? 'unknown',
      status: readCheckStatus(item.status),
      output: readString(item.output),
      required: readBoolean(item.required, true),
    }));
}

function readAttestation(value: unknown): ReleaseAttestationRecord {
  const record = isRecord(value) ? value : {};
  return {
    operatorName: readString(record.operatorName) ?? 'unknown',
    operatorRole: readString(record.operatorRole),
    approverName: readString(record.approverName) ?? 'unknown',
    approverRole: readString(record.approverRole),
    commitSha: readString(record.commitSha) ?? 'unknown',
    apiUrlUsed: readString(record.apiUrlUsed),
    webUrlUsed: readString(record.webUrlUsed),
    startedAt: readString(record.startedAt) ?? DEFAULT_RECORD_DATE,
    endedAt: readString(record.endedAt) ?? DEFAULT_RECORD_DATE,
    correctUrlsConfirmed: readBoolean(record.correctUrlsConfirmed),
    correctLaunchModeConfirmed: readBoolean(record.correctLaunchModeConfirmed),
    goNoGoCriteriaAcknowledged: readBoolean(record.goNoGoCriteriaAcknowledged),
    expectedLaunchMode: readString(record.expectedLaunchMode) ?? 'unknown',
    observedLaunchMode: readString(record.observedLaunchMode),
    notes: readString(record.notes),
    evidenceLinks: readStringArray(record.evidenceLinks),
  };
}

function readProtectedWorkerHealth(
  value: unknown,
  fallbackNotes: string | null,
): ReleaseProtectedWorkerHealth {
  const record = isRecord(value) ? value : {};
  return {
    status: readHealthStatus(record.status),
    notes: readString(record.notes) ?? fallbackNotes,
    summary: readString(record.summary),
    lastHeartbeatAt: readString(record.lastHeartbeatAt),
    lastProcessedJobAt: readString(record.lastProcessedJobAt),
    backlogCount: readNumber(record.backlogCount),
    failedCount: readNumber(record.failedCount),
    oldestBacklogAgeMinutes:
      record.oldestBacklogAgeMinutes == null ? null : readNumber(record.oldestBacklogAgeMinutes, 0),
  };
}

function readProtectedCronTask(value: unknown): ReleaseProtectedCronTask | null {
  if (!isRecord(value)) {
    return null;
  }

  return {
    key: readString(value.key) ?? 'unknown',
    label: readString(value.label) ?? 'Unknown task',
    status: readHealthStatus(value.status),
    lastSuccessAt: readString(value.lastSuccessAt),
    lastAttemptAt: readString(value.lastAttemptAt),
    backlogCount: readNumber(value.backlogCount),
    errorCount: readNumber(value.errorCount),
    staleMinutes: value.staleMinutes == null ? null : readNumber(value.staleMinutes, 0),
    summary: readString(value.summary),
  };
}

function readProtectedHealth(
  value: unknown,
  legacy: { workerHealth?: unknown; cronHealth?: unknown },
) {
  const record = isRecord(value) ? value : {};
  const workerLegacy = isRecord(legacy.workerHealth) ? legacy.workerHealth : {};
  const cronLegacy = isRecord(legacy.cronHealth) ? legacy.cronHealth : {};

  const workerRecord = isRecord(record.worker) ? record.worker : {};
  const cronRecord = isRecord(record.cron) ? record.cron : {};
  const worker = readProtectedWorkerHealth(
    {
      status: workerRecord.status ?? workerLegacy.status,
      notes: workerRecord.notes ?? workerLegacy.notes,
      summary: workerRecord.summary,
      lastHeartbeatAt: workerRecord.lastHeartbeatAt,
      lastProcessedJobAt: workerRecord.lastProcessedJobAt,
      backlogCount: workerRecord.backlogCount,
      failedCount: workerRecord.failedCount,
      oldestBacklogAgeMinutes: workerRecord.oldestBacklogAgeMinutes,
    },
    readString(workerLegacy.notes),
  );
  const cronTasks = Array.isArray(cronRecord.tasks)
    ? cronRecord.tasks
        .map(readProtectedCronTask)
        .filter((item): item is ReleaseProtectedCronTask => item != null)
    : [];

  return {
    readinessStatus: readHealthStatus(record.readinessStatus),
    readinessRecommendation: readRecommendation(record.readinessRecommendation),
    readinessReasons: readStringArray(record.readinessReasons),
    worker,
    cron: {
      status: readHealthStatus(cronRecord.status ?? cronLegacy.status),
      notes: readString(cronRecord.notes) ?? readString(cronLegacy.notes),
      summary: readString(cronRecord.summary),
      tasks: cronTasks,
    },
  } satisfies ReleaseProtectedHealthSnapshot;
}

function readPilotDrill(value: unknown): PilotDrillRecord | null {
  if (!isRecord(value)) {
    return null;
  }

  const drillKey = readString(value.drillKey) as PilotDrillKey | null;
  if (!drillKey || !allPilotDrillKeys.includes(drillKey)) {
    return null;
  }

  const recordedAt = readString(value.recordedAt) ?? DEFAULT_RECORD_DATE;
  const operatorName = readString(value.operatorName) ?? 'unknown';
  const reviewerName = readString(value.reviewerName) ?? 'unknown';
  return {
    drillKey,
    status: readPilotDrillStatus(value.status),
    environmentLabel: readString(value.environmentLabel) ?? 'unknown',
    environmentTag: readString(value.environmentTag) ?? 'unknown',
    commitSha: readString(value.commitSha) ?? 'unknown',
    operatorName,
    reviewerName,
    startedAt: readString(value.startedAt) ?? recordedAt,
    completedAt: readString(value.completedAt) ?? recordedAt,
    triggerMethod: readString(value.triggerMethod) ?? 'unknown',
    observedState: readString(value.observedState) ?? 'unknown',
    actionTaken: readString(value.actionTaken) ?? 'unknown',
    recoveryConfirmed: readString(value.recoveryConfirmed) ?? 'unknown',
    evidenceLinks: readStringArray(value.evidenceLinks),
    followUpNotes: readString(value.followUpNotes),
    recordedAt,
    releaseMetadata: readReleaseMetadata(value.releaseMetadata, {
      releaseSha: readString(value.commitSha) ?? 'unknown',
      environmentLabel: readString(value.environmentLabel) ?? 'unknown',
      expectedLaunchMode: readString(value.expectedLaunchMode) ?? 'unknown',
      workflowRunId: readString(value.workflowRunId),
      workflowRunUrl: readString(value.workflowRunUrl),
      operatorName,
      approverName: reviewerName,
      recordedAt,
      dryRun: readBoolean(value.dryRun),
      source: readRecordSource(value.source),
    }),
  };
}

function readRequiredDrills(value: unknown): PilotDrillSummary {
  const record = isRecord(value) ? value : {};
  const items = Array.isArray(record.items)
    ? record.items.map(readPilotDrill).filter((item): item is PilotDrillRecord => item != null)
    : [];
  const missing = Array.isArray(record.missing)
    ? record.missing.filter(
        (item): item is RequiredPilotDrillKey =>
          typeof item === 'string' &&
          requiredPilotDrillKeys.includes(item as RequiredPilotDrillKey),
      )
    : requiredPilotDrillKeys.filter(
        (key) => !items.some((item) => item.drillKey === key && item.status === 'completed'),
      );
  const stale = Array.isArray(record.stale)
    ? record.stale.filter(
        (item): item is RequiredPilotDrillKey =>
          typeof item === 'string' &&
          requiredPilotDrillKeys.includes(item as RequiredPilotDrillKey),
      )
    : [];

  return {
    totalRequired: readNumber(record.totalRequired, requiredPilotDrillKeys.length),
    completed: readNumber(
      record.completed,
      items.filter((item) => item.status === 'completed').length,
    ),
    failed: readNumber(record.failed, items.filter((item) => item.status === 'failed').length),
    missing,
    stale,
    items,
  };
}

function readPreflight(value: unknown): ReleasePreflightRecord {
  const record = isRecord(value) ? value : {};
  const toolchain = isRecord(record.toolchain) ? record.toolchain : {};
  const worktree = isRecord(record.worktree) ? record.worktree : {};
  const repoProof = isRecord(record.repoProof) ? record.repoProof : {};

  return {
    executedAt: readString(record.executedAt) ?? DEFAULT_RECORD_DATE,
    environmentTag: readString(record.environmentTag) ?? 'unknown',
    expectedLaunchMode: readString(record.expectedLaunchMode) ?? 'unknown',
    safeLiveTestingConfirmed: readBoolean(record.safeLiveTestingConfirmed),
    safeDatabaseConfirmed: readBoolean(record.safeDatabaseConfirmed),
    requiredEnvironment: readStringArray(record.requiredEnvironment),
    warnings: readStringArray(record.warnings),
    toolchain: {
      requiredNode: readString(toolchain.requiredNode),
      requiredNpm: readString(toolchain.requiredNpm),
      actualNode: readString(toolchain.actualNode),
      actualNpm: readString(toolchain.actualNpm),
    },
    worktree: {
      clean: readBoolean(worktree.clean),
      dirtyPaths: readStringArray(worktree.dirtyPaths),
      allowedDirtyPaths: readStringArray(worktree.allowedDirtyPaths),
      unauthorizedDirtyPaths: readStringArray(worktree.unauthorizedDirtyPaths),
    },
    repoProof: {
      command: readString(repoProof.command) ?? 'npm run release:repo-proof',
      artifactPath: readString(repoProof.artifactPath),
      commitSha: readString(repoProof.commitSha),
      recordedAt: readString(repoProof.recordedAt),
      passed: readBoolean(repoProof.passed),
      commands: readCommands(repoProof.commands),
    },
  };
}

function readLiveEvidence(value: unknown): ReleaseLiveEvidence | null {
  if (!isRecord(value)) {
    return null;
  }

  return {
    attestationSource: readEvidenceSource(value.attestationSource, 'file'),
    attestationRecordedAt: readString(value.attestationRecordedAt),
    healthCaptureRecordedAt: readString(value.healthCaptureRecordedAt),
    healthCaptureFreshUntil: readString(value.healthCaptureFreshUntil),
    healthCaptureActor: readString(value.healthCaptureActor),
    healthCaptureEnvironmentTag: readString(value.healthCaptureEnvironmentTag),
    drillSource: readEvidenceSource(value.drillSource, 'file'),
    requiredDrillMaxAgeHours: readNumber(
      value.requiredDrillMaxAgeHours,
      getRequiredPilotDrillMaxAgeHours(),
    ),
    bundleJsonPath: readString(value.bundleJsonPath),
  };
}

function readManagedRunner(value: unknown): ReleaseManagedRunnerRecord | null {
  if (!isRecord(value)) {
    return null;
  }

  return {
    runnerType: value.runnerType === 'managed' ? 'managed' : 'local',
    environmentName: readString(value.environmentName),
    workflowName: readString(value.workflowName),
    workflowRunId: readString(value.workflowRunId),
    workflowRunAttempt: readString(value.workflowRunAttempt),
    workflowRunUrl: readString(value.workflowRunUrl),
  };
}

function readHealthCapture(value: unknown): ReleaseHealthCaptureRecord | null {
  if (!isRecord(value)) {
    return null;
  }

  const backendHealth = isRecord(value.backendHealth) ? value.backendHealth : {};
  const pilotReadiness = isRecord(value.pilotReadiness) ? value.pilotReadiness : {};
  const capturedAt = readString(value.capturedAt) ?? DEFAULT_RECORD_DATE;
  const environmentLabel = readString(value.environmentLabel) ?? 'unknown';

  return {
    schemaVersion:
      value.schemaVersion === 'phase_2_10_health_capture'
        ? 'phase_2_10_health_capture'
        : value.schemaVersion === 'phase_2_9_health_capture'
          ? 'phase_2_9_health_capture'
          : 'phase_2_7_health_capture',
    environmentLabel,
    environmentTag: readString(value.environmentTag) ?? 'unknown',
    regionKey: readString(value.regionKey) ?? 'unknown',
    capturedAt,
    freshnessWindowMinutes: readNumber(
      value.freshnessWindowMinutes,
      getReleaseHealthFreshnessMinutes(),
    ),
    backendHealth: {
      ok: readBoolean(backendHealth.ok, false),
      service: readString(backendHealth.service) ?? 'duet-backend',
      readiness: readBoolean(backendHealth.readiness, false),
      commitSha: readString(backendHealth.commitSha),
      checkedAt: readString(backendHealth.checkedAt) ?? DEFAULT_RECORD_DATE,
    },
    protectedHealth: readProtectedHealth(value.protectedHealth, {}),
    pilotReadiness: {
      status: readHealthStatus(pilotReadiness.status),
      recommendation: readRecommendation(pilotReadiness.recommendation),
      reasons: readStringArray(pilotReadiness.reasons),
      effectiveMode: readString(pilotReadiness.effectiveMode) ?? 'unknown',
      effectiveLabel: readString(pilotReadiness.effectiveLabel) ?? 'unknown',
      workerStatus: readString(pilotReadiness.workerStatus) ?? 'unknown',
      cronStatus: readString(pilotReadiness.cronStatus) ?? 'unknown',
      workerBacklogCount: readNumber(pilotReadiness.workerBacklogCount),
      cronTaskCount: readNumber(pilotReadiness.cronTaskCount),
      moderationOpenCases: readNumber(pilotReadiness.moderationOpenCases),
      reportsEscalated24h: readNumber(pilotReadiness.reportsEscalated24h),
      privacyBacklogCount: readNumber(pilotReadiness.privacyBacklogCount),
      watchWindow: readString(pilotReadiness.watchWindow) ?? 'unknown',
      freezeRecommended: readBoolean(pilotReadiness.freezeRecommended),
    },
    notes: readString(value.notes),
    releaseMetadata: readReleaseMetadata(value.releaseMetadata, {
      releaseSha: readString(value.releaseSha) ?? readString(backendHealth.commitSha) ?? 'unknown',
      environmentLabel,
      expectedLaunchMode: readString(value.expectedLaunchMode) ?? 'unknown',
      workflowRunId: readString(value.workflowRunId),
      workflowRunUrl: readString(value.workflowRunUrl),
      operatorName: readString(value.operatorName),
      approverName: readString(value.approverName),
      recordedAt: capturedAt,
      dryRun: readBoolean(value.dryRun),
      source: readRecordSource(value.source),
    }),
  };
}

function readAttestationCapture(value: unknown): ReleaseAttestationCaptureRecord | null {
  if (!isRecord(value)) {
    return null;
  }

  const attestation = readAttestation(value.attestation);
  const environmentLabel = readString(value.environmentLabel) ?? 'unknown';
  const recordedAt = readString(value.recordedAt) ?? DEFAULT_RECORD_DATE;

  return {
    schemaVersion:
      value.schemaVersion === 'phase_2_10_attestation'
        ? 'phase_2_10_attestation'
        : value.schemaVersion === 'phase_2_9_attestation'
          ? 'phase_2_9_attestation'
          : 'phase_2_7_attestation',
    environmentLabel,
    environmentTag: readString(value.environmentTag) ?? 'unknown',
    recordedAt,
    attestation,
    manualChecks: readManualChecks(value.manualChecks),
    releaseMetadata: readReleaseMetadata(value.releaseMetadata, {
      releaseSha: readString(value.releaseSha) ?? attestation.commitSha,
      environmentLabel,
      expectedLaunchMode: attestation.expectedLaunchMode,
      workflowRunId: readString(value.workflowRunId),
      workflowRunUrl: readString(value.workflowRunUrl),
      operatorName: attestation.operatorName,
      approverName: attestation.approverName,
      recordedAt,
      dryRun: readBoolean(value.dryRun),
      source: readRecordSource(value.source, 'admin_ui'),
    }),
  };
}

function readCohortEvent(value: unknown): ReleaseCohortEventRecord | null {
  if (!isRecord(value)) {
    return null;
  }

  const environmentLabel = readString(value.environmentLabel) ?? 'unknown';
  const recordedAt = readString(value.recordedAt) ?? DEFAULT_RECORD_DATE;

  return {
    schemaVersion:
      value.schemaVersion === 'phase_2_10_cohort_event'
        ? 'phase_2_10_cohort_event'
        : value.schemaVersion === 'phase_2_9_cohort_event'
          ? 'phase_2_9_cohort_event'
          : 'phase_2_7_cohort_event',
    eventType: readCohortEventType(value.eventType),
    environmentLabel,
    regionKey: readString(value.regionKey) ?? 'unknown',
    effectiveModeBefore: readString(value.effectiveModeBefore) ?? 'unknown',
    effectiveModeAfter: readString(value.effectiveModeAfter) ?? 'unknown',
    cohortSizeCap: value.cohortSizeCap == null ? null : readNumber(value.cohortSizeCap),
    confirmationToken: readString(value.confirmationToken) ?? 'unknown',
    reason: readString(value.reason),
    linkedSignoffCommitSha: readString(value.linkedSignoffCommitSha),
    linkedSignoffRecordedAt: readString(value.linkedSignoffRecordedAt),
    linkedHealthCaptureAt: readString(value.linkedHealthCaptureAt),
    recordedAt,
    releaseMetadata: readReleaseMetadata(value.releaseMetadata, {
      releaseSha:
        readString(value.releaseSha) ?? readString(value.linkedSignoffCommitSha) ?? 'unknown',
      environmentLabel,
      expectedLaunchMode: readString(value.expectedLaunchMode) ?? 'unknown',
      workflowRunId: readString(value.workflowRunId),
      workflowRunUrl: readString(value.workflowRunUrl),
      operatorName: readString(value.operatorName),
      approverName: readString(value.approverName),
      recordedAt,
      dryRun: readBoolean(value.dryRun),
      source: readRecordSource(value.source, 'admin_ui'),
    }),
  };
}

export function parseReleaseSignoffRecord(value: unknown): ReleaseSignoffRecord | null {
  if (!isRecord(value)) {
    return null;
  }

  const protectedHealth = readProtectedHealth(value.protectedHealth, {
    workerHealth: value.workerHealth,
    cronHealth: value.cronHealth,
  });
  const manualChecks = readManualChecks(value.manualChecks);
  const cronTasks = protectedHealth.cron.tasks;
  const attestation = readAttestation(value.attestation);
  const preflight = readPreflight(value.preflight);
  const managedRunner = readManagedRunner(value.managedRunner);
  const recommendation = readRecommendation(value.recommendation);
  const recordedAt = readString(value.recordedAt) ?? DEFAULT_RECORD_DATE;
  const environmentLabel = readString(value.environmentLabel) ?? 'unknown';
  const releaseMetadata = readReleaseMetadata(value.releaseMetadata, {
    releaseSha: readString(value.releaseSha) ?? readString(value.commitSha) ?? 'unknown',
    environmentLabel,
    expectedLaunchMode: readString(value.expectedLaunchMode) ?? preflight.expectedLaunchMode,
    workflowRunId: readString(value.workflowRunId) ?? managedRunner?.workflowRunId ?? null,
    workflowRunUrl: readString(value.workflowRunUrl) ?? managedRunner?.workflowRunUrl ?? null,
    operatorName: readString(value.operatorName) ?? attestation.operatorName,
    approverName: readString(value.approverName) ?? attestation.approverName,
    recordedAt,
    dryRun: readBoolean(value.dryRun),
    source: readRecordSource(
      value.source,
      managedRunner?.runnerType === 'managed' ? 'managed_runner' : 'unknown',
    ),
  });

  return {
    schemaVersion:
      value.schemaVersion === 'phase_2_10'
        ? 'phase_2_10'
        : value.schemaVersion === 'phase_2_9'
          ? 'phase_2_9'
          : value.schemaVersion === 'phase_2_8'
            ? 'phase_2_8'
            : value.schemaVersion === 'phase_2_7'
              ? 'phase_2_7'
              : 'phase_2_6',
    reviewer: readString(value.reviewer) ?? 'unknown',
    environmentLabel,
    environmentTag: readString(value.environmentTag),
    commitSha: readString(value.commitSha) ?? 'unknown',
    apiUrl: readString(value.apiUrl) ?? 'unknown',
    webUrl: readString(value.webUrl) ?? 'unknown',
    migrationVersion: readString(value.migrationVersion) ?? 'unknown',
    attestation,
    workerHealth: {
      status: readHealthStatus(
        value.workerHealth && isRecord(value.workerHealth)
          ? value.workerHealth.status
          : protectedHealth.worker.status,
      ),
      notes: readString(
        value.workerHealth && isRecord(value.workerHealth)
          ? value.workerHealth.notes
          : protectedHealth.worker.notes,
      ),
      lastHeartbeatAt:
        readString(
          value.workerHealth && isRecord(value.workerHealth)
            ? value.workerHealth.lastHeartbeatAt
            : null,
        ) ?? protectedHealth.worker.lastHeartbeatAt,
      lastProcessedJobAt:
        readString(
          value.workerHealth && isRecord(value.workerHealth)
            ? value.workerHealth.lastProcessedJobAt
            : null,
        ) ?? protectedHealth.worker.lastProcessedJobAt,
      backlogCount:
        value.workerHealth && isRecord(value.workerHealth)
          ? readNumber(value.workerHealth.backlogCount, protectedHealth.worker.backlogCount)
          : protectedHealth.worker.backlogCount,
      failedCount:
        value.workerHealth && isRecord(value.workerHealth)
          ? readNumber(value.workerHealth.failedCount, protectedHealth.worker.failedCount)
          : protectedHealth.worker.failedCount,
    },
    cronHealth: {
      status: readHealthStatus(
        value.cronHealth && isRecord(value.cronHealth)
          ? value.cronHealth.status
          : protectedHealth.cron.status,
      ),
      notes: readString(
        value.cronHealth && isRecord(value.cronHealth)
          ? value.cronHealth.notes
          : protectedHealth.cron.notes,
      ),
      staleTaskCount:
        value.cronHealth && isRecord(value.cronHealth)
          ? readNumber(
              value.cronHealth.staleTaskCount,
              cronTasks.filter((task) => task.status !== 'green').length,
            )
          : cronTasks.filter((task) => task.status !== 'green').length,
      taskCount:
        value.cronHealth && isRecord(value.cronHealth)
          ? readNumber(value.cronHealth.taskCount, cronTasks.length)
          : cronTasks.length,
    },
    protectedHealth,
    commands: readCommands(value.commands),
    manualChecks,
    requiredDrills: readRequiredDrills(value.requiredDrills),
    preflight,
    recommendation,
    summary: readString(value.summary),
    liveEvidence: readLiveEvidence(value.liveEvidence),
    managedRunner,
    releaseMetadata,
    authoritativeOutcome: readAuthoritativeOutcome(value.authoritativeOutcome, {
      recommendation,
      dryRun: releaseMetadata?.dryRun ?? false,
    }),
    recordedAt,
  };
}

export function parseReleaseAttestationCaptureRecord(
  value: unknown,
): ReleaseAttestationCaptureRecord | null {
  return readAttestationCapture(value);
}

export function parseReleaseHealthCaptureRecord(value: unknown): ReleaseHealthCaptureRecord | null {
  return readHealthCapture(value);
}

export function parseReleaseCohortEventRecord(value: unknown): ReleaseCohortEventRecord | null {
  return readCohortEvent(value);
}

export function getReleaseSignoffStaleAfterHours(): number {
  const parsed = Number.parseInt(process.env.RELEASE_SIGNOFF_STALE_HOURS ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 4;
}

export function getReleaseHealthFreshnessMinutes(): number {
  const parsed = Number.parseInt(process.env.RELEASE_HEALTH_CAPTURE_FRESHNESS_MINUTES ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 20;
}

export function getRequiredPilotDrillMaxAgeHours(): number {
  const parsed = Number.parseInt(process.env.RELEASE_REQUIRED_DRILL_MAX_AGE_HOURS ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 168;
}

function hoursBetween(a: string, b = new Date().toISOString()): number | null {
  const start = new Date(a);
  const end = new Date(b);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return null;
  }
  return Number(((end.getTime() - start.getTime()) / (60 * 60 * 1000)).toFixed(2));
}

function minutesBetween(a: string, b = new Date().toISOString()): number | null {
  const start = new Date(a);
  const end = new Date(b);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return null;
  }
  return Number(((end.getTime() - start.getTime()) / (60 * 1000)).toFixed(2));
}

function listRequiredCommandFailures(record: ReleaseSignoffRecord): string[] {
  return record.commands
    .filter((command) => command.required && command.status !== 'passed')
    .map((command) => `Required command did not pass: ${command.name}.`);
}

function listManualCheckFailures(record: ReleaseSignoffRecord): string[] {
  return requiredManualCheckKeys
    .filter((key) => record.manualChecks[key].status !== 'passed')
    .map((key) => `${releaseManualCheckDefinitions[key]} is not attested as passed.`);
}

export function listReleaseSignoffBlockers(
  record: ReleaseSignoffRecord | null,
  nowIso = new Date().toISOString(),
): string[] {
  if (!record) {
    return ['No recorded release signoff is attached to the active environment.'];
  }

  const blockers: string[] = [];
  blockers.push(...listRequiredCommandFailures(record));
  blockers.push(...listManualCheckFailures(record));

  if (!record.attestation.correctUrlsConfirmed) {
    blockers.push('Attestation does not confirm the correct URLs were used.');
  }
  if (!record.attestation.correctLaunchModeConfirmed) {
    blockers.push('Attestation does not confirm the intended launch mode.');
  }
  if (!record.attestation.goNoGoCriteriaAcknowledged) {
    blockers.push('Attestation does not acknowledge the go / no-go criteria.');
  }
  if (!record.attestation.commitSha || record.attestation.commitSha !== record.commitSha) {
    blockers.push('Attestation commit SHA does not match the release signoff commit.');
  }
  if (!record.attestation.apiUrlUsed || record.attestation.apiUrlUsed !== record.apiUrl) {
    blockers.push('Attestation does not confirm the API URL used for the release signoff.');
  }
  if (!record.attestation.webUrlUsed || record.attestation.webUrlUsed !== record.webUrl) {
    blockers.push('Attestation does not confirm the web URL used for the release signoff.');
  }
  if (!record.attestation.operatorName || record.attestation.operatorName === 'unknown') {
    blockers.push('Named operator attestation is missing.');
  }
  if (!record.attestation.approverName || record.attestation.approverName === 'unknown') {
    blockers.push('Named reviewer / approver attestation is missing.');
  }
  if (
    record.releaseMetadata?.releaseSha &&
    record.releaseMetadata.releaseSha !== record.commitSha
  ) {
    blockers.push('Release metadata SHA does not match the release signoff commit.');
  }
  if (record.schemaVersion === 'phase_2_10') {
    if (!record.releaseMetadata) {
      blockers.push('Release signoff is missing Phase 2.10 release metadata.');
    } else {
      if (record.releaseMetadata.source !== 'managed_runner') {
        blockers.push('Release signoff was not recorded by the managed runner.');
      }
      if (record.releaseMetadata.dryRun) {
        blockers.push('Release signoff is marked dry-run and is not authoritative.');
      }
      if (!record.releaseMetadata.workflowRunId || !record.releaseMetadata.workflowRunUrl) {
        blockers.push('Release signoff is missing managed workflow metadata.');
      }
    }
    if (record.authoritativeOutcome === 'awaiting_operator_dispatch') {
      blockers.push('Release signoff is awaiting operator dispatch.');
    }
    if (record.authoritativeOutcome === 'no_go/freeze') {
      blockers.push('Release signoff outcome is no_go/freeze.');
    }
  }
  if (record.workerHealth.status === 'red') {
    blockers.push('Protected worker health is red.');
  }
  if (record.cronHealth.status === 'red') {
    blockers.push('Protected cron health is red.');
  }
  if (record.requiredDrills.missing.length) {
    blockers.push(
      `Required drills are missing evidence: ${record.requiredDrills.missing
        .map((key) => requiredPilotDrillDefinitions[key])
        .join(', ')}.`,
    );
  }
  if (record.requiredDrills.stale.length) {
    blockers.push(
      `Required drills are stale: ${record.requiredDrills.stale
        .map((key) => requiredPilotDrillDefinitions[key])
        .join(', ')}.`,
    );
  }
  if (record.requiredDrills.failed > 0) {
    blockers.push('At least one recorded drill failed.');
  }
  if (record.schemaVersion === 'phase_2_8' || record.schemaVersion === 'phase_2_9') {
    if (!record.preflight.repoProof) {
      blockers.push('Release signoff is missing repo-proof metadata.');
    } else {
      if (!record.preflight.repoProof.passed) {
        blockers.push('Repo-proof did not pass for this release signoff.');
      }
      if (record.preflight.repoProof.commitSha !== record.commitSha) {
        blockers.push('Repo-proof was not recorded on the same commit as the release signoff.');
      }
    }
    if (record.preflight.worktree && !record.preflight.worktree.clean) {
      blockers.push('Release signoff was recorded from a dirty worktree.');
    }
  }
  if (record.requiredDrills.items.some((item) => item.commitSha !== record.commitSha)) {
    blockers.push('Drill evidence commit SHA does not match the release signoff commit.');
  }

  const ageHours = hoursBetween(record.recordedAt, nowIso);
  const staleAfterHours = getReleaseSignoffStaleAfterHours();
  if (ageHours != null && ageHours > staleAfterHours) {
    blockers.push(`Release signoff is stale (${ageHours}h old, limit ${staleAfterHours}h).`);
  }

  return blockers;
}

export function isReleaseHealthCaptureFresh(
  record: ReleaseHealthCaptureRecord | null,
  nowIso = new Date().toISOString(),
): boolean {
  if (!record) {
    return false;
  }

  const ageMinutes = minutesBetween(record.capturedAt, nowIso);
  if (ageMinutes == null) {
    return false;
  }
  return ageMinutes <= record.freshnessWindowMinutes;
}

function withRequestIdNotes(
  requestId?: string | null,
  ...notes: Array<string | null | undefined>
): string | undefined {
  const parts = [
    requestId?.trim() ? `requestId=${requestId.trim()}` : null,
    ...notes.map((note) => readString(note)),
  ].filter((part): part is string => part != null);
  return parts.length ? parts.join(' | ') : undefined;
}

function applyRecordedAtFallback<T extends { recordedAt: string }>(record: T, createdAt: Date): T {
  if (!record.recordedAt || record.recordedAt === DEFAULT_RECORD_DATE) {
    record.recordedAt = createdAt.toISOString();
  }
  return record;
}

function applyCapturedAtFallback<T extends { capturedAt: string }>(record: T, createdAt: Date): T {
  if (!record.capturedAt || record.capturedAt === DEFAULT_RECORD_DATE) {
    record.capturedAt = createdAt.toISOString();
  }
  return record;
}

async function findLatestAuditRecord<T>(input: {
  action: string;
  entityType: string;
  entityId?: string;
  parse: (value: unknown) => T | null;
}): Promise<{ parsed: T; createdAt: Date } | null> {
  let record: { after: Prisma.JsonValue; createdAt: Date } | null;
  try {
    record = await prisma.adminAudit.findFirst({
      where: {
        action: input.action,
        entityType: input.entityType,
        ...(input.entityId ? { entityId: input.entityId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      select: {
        after: true,
        createdAt: true,
      },
    });
  } catch (error) {
    if (isMissingAdminAuditStorageError(error)) {
      return null;
    }
    throw error;
  }

  const parsed = input.parse(record?.after ?? null);
  if (!record || !parsed) {
    return null;
  }
  return {
    parsed,
    createdAt: record.createdAt,
  };
}

export async function recordReleaseAttestationCapture(input: {
  actor: string;
  payload: ReleaseAttestationCaptureRecord;
  requestId?: string | null;
}) {
  return prisma.adminAudit.create({
    data: {
      actor: input.actor,
      action: 'release.attestation.capture',
      entityType: 'release_attestation',
      entityId: `${input.payload.environmentTag}:${input.payload.recordedAt}`,
      after: input.payload as Prisma.InputJsonValue,
      notes: withRequestIdNotes(input.requestId),
    },
  });
}

export async function getLatestReleaseAttestationCaptureRecord(): Promise<ReleaseAttestationCaptureRecord | null> {
  const result = await findLatestAuditRecord({
    action: 'release.attestation.capture',
    entityType: 'release_attestation',
    parse: parseReleaseAttestationCaptureRecord,
  });

  if (!result) {
    return null;
  }
  if (!result.parsed.recordedAt || result.parsed.recordedAt === DEFAULT_RECORD_DATE) {
    result.parsed.recordedAt = result.createdAt.toISOString();
  }
  return result.parsed;
}

export async function recordReleaseHealthCapture(input: {
  actor: string;
  payload: ReleaseHealthCaptureRecord;
  requestId?: string | null;
}) {
  return prisma.adminAudit.create({
    data: {
      actor: input.actor,
      action: 'release.health.capture',
      entityType: 'release_health_capture',
      entityId: `${input.payload.environmentTag}:${input.payload.capturedAt}`,
      after: input.payload as Prisma.InputJsonValue,
      notes: withRequestIdNotes(input.requestId),
    },
  });
}

export async function getLatestReleaseHealthCaptureRecord(): Promise<ReleaseHealthCaptureRecord | null> {
  const result = await findLatestAuditRecord({
    action: 'release.health.capture',
    entityType: 'release_health_capture',
    parse: parseReleaseHealthCaptureRecord,
  });

  if (!result) {
    return null;
  }
  return applyCapturedAtFallback(result.parsed, result.createdAt);
}

export async function recordReleaseSignoff(input: {
  actor: string;
  payload: ReleaseSignoffRecord;
  requestId?: string | null;
}) {
  return prisma.adminAudit.create({
    data: {
      actor: input.actor,
      action: 'release.signoff.record',
      entityType: 'release_signoff',
      entityId: `${input.payload.environmentLabel}:${input.payload.commitSha}`,
      after: input.payload as Prisma.InputJsonValue,
      notes: withRequestIdNotes(
        input.requestId,
        input.payload.environmentTag ? `environmentTag=${input.payload.environmentTag}` : null,
      ),
    },
  });
}

export async function getLatestReleaseSignoffRecord(): Promise<ReleaseSignoffRecord | null> {
  const result = await findLatestAuditRecord({
    action: 'release.signoff.record',
    entityType: 'release_signoff',
    parse: parseReleaseSignoffRecord,
  });

  if (!result) {
    return null;
  }
  return applyRecordedAtFallback(result.parsed, result.createdAt);
}

export async function recordPilotDrillEvidence(input: {
  actor: string;
  payload: PilotDrillRecord;
  requestId?: string | null;
}) {
  return prisma.adminAudit.create({
    data: {
      actor: input.actor,
      action: 'release.drill.record',
      entityType: 'pilot_drill',
      entityId: input.payload.drillKey,
      after: input.payload as Prisma.InputJsonValue,
      notes: withRequestIdNotes(input.requestId),
    },
  });
}

export async function getLatestPilotDrillSummary(
  nowIso = new Date().toISOString(),
  filter?: {
    environmentLabel?: string | null;
    environmentTag?: string | null;
    commitSha?: string | null;
  },
): Promise<PilotDrillSummary> {
  let records: Array<{ entityId: string; after: Prisma.JsonValue; createdAt: Date }>;
  try {
    records = await prisma.adminAudit.findMany({
      where: {
        action: 'release.drill.record',
        entityType: 'pilot_drill',
      },
      orderBy: { createdAt: 'desc' },
      select: {
        entityId: true,
        after: true,
        createdAt: true,
      },
    });
  } catch (error) {
    if (isMissingAdminAuditStorageError(error)) {
      return emptyPilotDrillSummary();
    }
    throw error;
  }

  const latestByKey = new Map<PilotDrillKey, PilotDrillRecord>();

  for (const record of records) {
    const entityId = record.entityId as PilotDrillKey;
    if (latestByKey.has(entityId) || !allPilotDrillKeys.includes(entityId)) {
      continue;
    }

    const parsed = readPilotDrill(record.after);
    if (!parsed) {
      continue;
    }
    if (filter?.environmentLabel && parsed.environmentLabel !== filter.environmentLabel) {
      continue;
    }
    if (filter?.environmentTag && parsed.environmentTag !== filter.environmentTag) {
      continue;
    }
    if (filter?.commitSha && parsed.commitSha !== filter.commitSha) {
      continue;
    }
    if (!parsed.recordedAt || parsed.recordedAt === DEFAULT_RECORD_DATE) {
      parsed.recordedAt = record.createdAt.toISOString();
    }
    if (!parsed.startedAt || parsed.startedAt === DEFAULT_RECORD_DATE) {
      parsed.startedAt = parsed.recordedAt;
    }
    if (!parsed.completedAt || parsed.completedAt === DEFAULT_RECORD_DATE) {
      parsed.completedAt = parsed.recordedAt;
    }
    latestByKey.set(entityId, parsed);
  }

  const items = allPilotDrillKeys
    .map((key) => latestByKey.get(key))
    .filter((item): item is PilotDrillRecord => item != null);
  const missing = requiredPilotDrillKeys.filter(
    (key) => latestByKey.get(key)?.status !== 'completed',
  );
  const maxAgeHours = getRequiredPilotDrillMaxAgeHours();
  const stale = items
    .filter((item) => item.status === 'completed')
    .filter((item) => {
      const completedAt = item.completedAt ?? item.recordedAt;
      const ageHours = hoursBetween(completedAt, nowIso);
      return ageHours != null && ageHours > maxAgeHours;
    })
    .map((item) => item.drillKey)
    .filter(isRequiredPilotDrillKey);

  return {
    totalRequired: requiredPilotDrillKeys.length,
    completed: items.filter((item) => item.status === 'completed').length,
    failed: items.filter((item) => item.status === 'failed').length,
    missing,
    stale,
    items,
  };
}

export async function recordReleaseCohortEvent(input: {
  actor: string;
  payload: ReleaseCohortEventRecord;
  requestId?: string | null;
}) {
  return prisma.adminAudit.create({
    data: {
      actor: input.actor,
      action: `release.cohort.${input.payload.eventType}`,
      entityType: 'release_cohort_event',
      entityId: `${input.payload.eventType}:${input.payload.regionKey}:${input.payload.recordedAt}`,
      after: input.payload as Prisma.InputJsonValue,
      notes: withRequestIdNotes(
        input.requestId,
        input.payload.reason ? `reason=${input.payload.reason}` : null,
      ),
    },
  });
}

export async function getLatestReleaseCohortEvent(
  eventType: ReleaseCohortEventType,
): Promise<ReleaseCohortEventRecord | null> {
  const result = await findLatestAuditRecord({
    action: `release.cohort.${eventType}`,
    entityType: 'release_cohort_event',
    parse: parseReleaseCohortEventRecord,
  });

  if (!result) {
    return null;
  }
  return applyRecordedAtFallback(result.parsed, result.createdAt);
}

export async function getFirstCohortActivationGate(
  nowIso = new Date().toISOString(),
): Promise<ReleaseCohortActivationGate> {
  const [latestSignoff, latestHealthCapture, latestAttestation, latestFreeze] = await Promise.all([
    getLatestReleaseSignoffRecord(),
    getLatestReleaseHealthCaptureRecord(),
    getLatestReleaseAttestationCaptureRecord(),
    getLatestReleaseCohortEvent('freeze'),
  ]);
  const drillSummary = await getLatestPilotDrillSummary(
    nowIso,
    latestSignoff
      ? {
          environmentLabel: latestSignoff.environmentLabel,
          environmentTag: latestSignoff.environmentTag,
          commitSha: latestSignoff.commitSha,
        }
      : undefined,
  );

  const blockers = listReleaseSignoffBlockers(latestSignoff, nowIso);
  const staleAfterHours = getReleaseSignoffStaleAfterHours();
  const healthFreshnessMinutes = getReleaseHealthFreshnessMinutes();
  const requiredDrillMaxAgeHours = getRequiredPilotDrillMaxAgeHours();

  if (!latestSignoff) {
    return {
      allowed: false,
      blockers,
      staleAfterHours,
      healthFreshnessMinutes,
      requiredDrillMaxAgeHours,
      latestSignoff,
      latestHealthCapture,
      drillSummary,
    };
  }

  if (latestSignoff.schemaVersion !== 'phase_2_10') {
    blockers.push(
      'Latest signoff does not meet the Phase 2.10 managed release evidence requirements.',
    );
  }
  if (latestSignoff.authoritativeOutcome !== 'pilot_go') {
    blockers.push(
      latestSignoff.authoritativeOutcome === 'awaiting_operator_dispatch'
        ? 'Latest signoff is awaiting operator dispatch.'
        : 'Latest signoff is not a real go.',
    );
  }
  if (latestSignoff.preflight.expectedLaunchMode !== 'invite_only_small_cohort') {
    blockers.push('Latest signoff was not recorded for invite_only_small_cohort.');
  }
  if (!latestSignoff.releaseMetadata) {
    blockers.push('Latest signoff is missing Phase 2.10 release metadata.');
  } else {
    if (latestSignoff.releaseMetadata.dryRun) {
      blockers.push('Latest signoff is a dry-run and cannot unlock activation.');
    }
    if (latestSignoff.releaseMetadata.source !== 'managed_runner') {
      blockers.push('Latest signoff was not recorded by the managed runner.');
    }
    if (
      !latestSignoff.releaseMetadata.workflowRunId ||
      !latestSignoff.releaseMetadata.workflowRunUrl
    ) {
      blockers.push('Latest signoff is missing the workflow run audit trail.');
    }
  }
  if (!latestSignoff.liveEvidence) {
    blockers.push('Latest signoff is missing the live evidence bundle metadata.');
  } else {
    if (latestSignoff.liveEvidence.attestationSource !== 'backend_capture') {
      blockers.push('Latest signoff is not backed by a captured operator attestation.');
    }
    if (latestSignoff.liveEvidence.drillSource !== 'backend_capture') {
      blockers.push('Latest signoff is not backed by captured drill evidence.');
    }
    if (!latestSignoff.liveEvidence.healthCaptureRecordedAt) {
      blockers.push('Latest signoff is missing a protected live health capture reference.');
    }
  }

  if (!latestAttestation) {
    blockers.push('No captured operator attestation is recorded for this environment.');
  } else if (
    latestSignoff.environmentTag &&
    latestAttestation.environmentTag !== latestSignoff.environmentTag
  ) {
    blockers.push('Latest attestation was captured for a different environment tag.');
  } else if (latestAttestation.attestation.commitSha !== latestSignoff.commitSha) {
    blockers.push('Latest attestation was captured for a different commit.');
  } else if (latestAttestation.releaseMetadata?.dryRun) {
    blockers.push('Latest attestation was recorded as dry-run evidence.');
  }

  if (!latestHealthCapture) {
    blockers.push('No protected live health capture is recorded for this environment.');
  } else {
    if (!isReleaseHealthCaptureFresh(latestHealthCapture, nowIso)) {
      blockers.push(
        `Protected live health capture is stale (limit ${latestHealthCapture.freshnessWindowMinutes} minutes).`,
      );
    }
    if (
      latestSignoff.environmentTag &&
      latestHealthCapture.environmentTag !== latestSignoff.environmentTag
    ) {
      blockers.push(
        'Latest protected health capture was recorded for a different environment tag.',
      );
    }
    if (!latestHealthCapture.backendHealth.ok || !latestHealthCapture.backendHealth.readiness) {
      blockers.push('Backend health capture is not ready.');
    }
    if (
      latestHealthCapture.backendHealth.commitSha &&
      latestHealthCapture.backendHealth.commitSha !== latestSignoff.commitSha
    ) {
      blockers.push('Protected live health capture was recorded on a different backend commit.');
    }
    if (latestHealthCapture.releaseMetadata?.dryRun) {
      blockers.push('Protected live health capture was recorded as dry-run evidence.');
    }
    if (
      latestHealthCapture.releaseMetadata &&
      latestHealthCapture.releaseMetadata.source !== 'managed_runner'
    ) {
      blockers.push('Protected live health capture was not recorded by the managed runner.');
    }
    if (latestHealthCapture.protectedHealth.readinessStatus === 'red') {
      blockers.push('Protected live health capture is red.');
    }
    if (latestHealthCapture.pilotReadiness.recommendation !== 'pilot_go') {
      blockers.push('Protected live health capture does not recommend go.');
    }
    if (latestHealthCapture.pilotReadiness.freezeRecommended) {
      blockers.push('Current watch thresholds recommend freeze instead of activation.');
    }
  }

  if (drillSummary.missing.length) {
    blockers.push(
      `Pilot drills still missing completed evidence: ${drillSummary.missing
        .map((key) => requiredPilotDrillDefinitions[key])
        .join(', ')}.`,
    );
  }
  if (drillSummary.stale.length) {
    blockers.push(
      `Pilot drills are outside the ${requiredDrillMaxAgeHours}h recency window: ${drillSummary.stale
        .map((key) => requiredPilotDrillDefinitions[key])
        .join(', ')}.`,
    );
  }
  if (drillSummary.failed > 0) {
    blockers.push('At least one required pilot drill is marked failed.');
  }
  if (drillSummary.items.some((item) => item.releaseMetadata?.dryRun)) {
    blockers.push('Pilot drills include dry-run evidence and cannot unlock activation.');
  }
  if (
    latestFreeze &&
    new Date(latestFreeze.recordedAt).getTime() > new Date(latestSignoff.recordedAt).getTime()
  ) {
    blockers.push(
      `Launch posture is frozen: ${latestFreeze.reason ?? 'freeze event recorded after the latest signoff'}.`,
    );
  }

  return {
    allowed: blockers.length === 0,
    blockers,
    staleAfterHours,
    healthFreshnessMinutes,
    requiredDrillMaxAgeHours,
    latestSignoff,
    latestHealthCapture,
    drillSummary,
  };
}

function buildReleaseLaunchPosture(input: {
  latestSignoff: ReleaseSignoffRecord | null;
  latestFreeze: ReleaseCohortEventRecord | null;
  activationGate: ReleaseCohortActivationGate;
  nowIso: string;
}): ReleaseLaunchPosture {
  const { latestSignoff, latestFreeze, activationGate, nowIso } = input;
  if (!latestSignoff) {
    return {
      status: 'unknown',
      reason: 'No recorded release signoff is attached to the active environment.',
      commitSha: null,
      environmentLabel: null,
      environmentTag: null,
      expectedLaunchMode: null,
      latestRecordedAt: null,
      eligibleForActivation: false,
      authoritativeOutcome: null,
      dryRun: false,
      source: null,
      workflowRunUrl: null,
    };
  }

  const ageHours = hoursBetween(latestSignoff.recordedAt, nowIso);
  const stale = ageHours != null && ageHours > getReleaseSignoffStaleAfterHours();
  const frozen =
    latestFreeze &&
    new Date(latestFreeze.recordedAt).getTime() > new Date(latestSignoff.recordedAt).getTime();
  const status = frozen
    ? 'freeze'
    : latestSignoff.authoritativeOutcome === 'awaiting_operator_dispatch'
      ? 'awaiting_operator_dispatch'
      : stale
        ? 'stale'
        : activationGate.allowed && latestSignoff.authoritativeOutcome === 'pilot_go'
          ? 'pilot_go'
          : 'no_go';

  return {
    status,
    reason:
      status === 'freeze'
        ? (latestFreeze?.reason ?? 'A freeze event was recorded after the latest signoff.')
        : (activationGate.blockers[0] ?? latestSignoff.summary ?? null),
    commitSha: latestSignoff.commitSha,
    environmentLabel: latestSignoff.environmentLabel,
    environmentTag: latestSignoff.environmentTag,
    expectedLaunchMode: latestSignoff.preflight.expectedLaunchMode,
    latestRecordedAt: latestSignoff.recordedAt,
    eligibleForActivation: activationGate.allowed,
    authoritativeOutcome: latestSignoff.authoritativeOutcome,
    dryRun: latestSignoff.releaseMetadata?.dryRun ?? false,
    source: latestSignoff.releaseMetadata?.source ?? null,
    workflowRunUrl:
      latestSignoff.releaseMetadata?.workflowRunUrl ??
      latestSignoff.managedRunner?.workflowRunUrl ??
      null,
  };
}

function buildReleaseBlockerLedger(bundle: {
  activationGate: ReleaseCohortActivationGate;
  latestFreeze: ReleaseCohortEventRecord | null;
  latestSignoff: ReleaseSignoffRecord | null;
}): string[] {
  const blockers = bundle.activationGate.blockers.length
    ? bundle.activationGate.blockers
    : bundle.latestFreeze?.reason
      ? [bundle.latestFreeze.reason]
      : bundle.latestSignoff?.summary
        ? [bundle.latestSignoff.summary]
        : [];
  return [...new Set(blockers)];
}

function buildDecisionSummaryMarkdown(bundle: {
  generatedAt: string;
  latestSignoff: ReleaseSignoffRecord | null;
  latestActivation: ReleaseCohortEventRecord | null;
  latestFreeze: ReleaseCohortEventRecord | null;
  launchPosture: ReleaseLaunchPosture;
  blockerLedger: string[];
}): string {
  const signoff = bundle.latestSignoff;
  const blockers = bundle.blockerLedger.length
    ? bundle.blockerLedger.map((item) => `- ${item}`).join('\n')
    : '- none';

  return `# Release Decision Summary

- Generated at: ${bundle.generatedAt}
- Launch posture: ${bundle.launchPosture.status}
- Authoritative outcome: ${bundle.launchPosture.authoritativeOutcome ?? 'unknown'}
- Environment: ${signoff?.environmentLabel ?? 'unknown'}${signoff?.environmentTag ? ` (${signoff.environmentTag})` : ''}
- Release SHA: ${signoff?.releaseMetadata?.releaseSha ?? signoff?.commitSha ?? 'unknown'}
- Expected launch mode: ${signoff?.preflight.expectedLaunchMode ?? 'unknown'}
- Evidence source: ${signoff?.releaseMetadata?.source ?? 'unknown'}
- Dry run: ${signoff?.releaseMetadata?.dryRun ? 'yes' : 'no'}
- Workflow run: ${signoff?.releaseMetadata?.workflowRunUrl ?? signoff?.managedRunner?.workflowRunUrl ?? 'n/a'}
- Latest activation: ${bundle.latestActivation?.recordedAt ?? 'none'}
- Latest freeze: ${bundle.latestFreeze?.recordedAt ?? 'none'}

## Summary

${bundle.launchPosture.reason ?? signoff?.summary ?? 'No persisted release decision summary is available.'}

## Blocker Ledger

${blockers}
`;
}

export async function getLatestReleaseEvidenceBundle(
  nowIso = new Date().toISOString(),
): Promise<ReleaseEvidenceBundle> {
  const [latestSignoff, latestAttestation, latestHealthCapture, latestActivation, latestFreeze] =
    await Promise.all([
      getLatestReleaseSignoffRecord(),
      getLatestReleaseAttestationCaptureRecord(),
      getLatestReleaseHealthCaptureRecord(),
      getLatestReleaseCohortEvent('activation'),
      getLatestReleaseCohortEvent('freeze'),
    ]);
  const activationGate = await getFirstCohortActivationGate(nowIso);
  const drillSummary = latestSignoff
    ? await getLatestPilotDrillSummary(nowIso, {
        environmentLabel: latestSignoff.environmentLabel,
        environmentTag: latestSignoff.environmentTag,
        commitSha: latestSignoff.commitSha,
      })
    : await getLatestPilotDrillSummary(nowIso);

  const launchPosture = buildReleaseLaunchPosture({
    latestSignoff,
    latestFreeze,
    activationGate,
    nowIso,
  });
  const blockerLedger = buildReleaseBlockerLedger({
    activationGate,
    latestFreeze,
    latestSignoff,
  });
  const bundle: ReleaseEvidenceBundle = {
    generatedAt: nowIso,
    latestSignoff,
    latestAttestation,
    latestHealthCapture,
    drillSummary,
    latestActivation,
    latestFreeze,
    launchPosture,
    activationGate,
    blockerLedger,
    decisionSummaryMarkdown: '',
  };
  bundle.decisionSummaryMarkdown = buildDecisionSummaryMarkdown(bundle);
  return bundle;
}
