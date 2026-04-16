import { Prisma } from "../prismaClient";

import { prisma } from "../db/prisma";

export type ReleaseCheckStatus = "passed" | "failed" | "skipped" | "not_run";
export type ReleaseRecommendation = "pilot_go" | "pilot_go_with_restrictions" | "no_go";
export type ReleaseHealthStatus = "green" | "yellow" | "red";
export type PilotDrillStatus = "completed" | "failed" | "pending";

export const releaseManualCheckDefinitions = {
  memberLoginLaunchGate: "Member login + launch gate",
  inviteWaitlistPath: "Invite and waitlist path",
  verificationStatusSurface: "Verification status surface",
  privacyExport: "Privacy export surface",
  privacyDeletion: "Privacy deletion surface",
  reportToModerationCase: "Report submission -> moderation case creation",
  adminOpsVisibility: "Admin ops visibility",
  workerCronHealthVisibility: "Worker / cron health visibility",
  launchModeAuditTrail: "Launch mode visibility and audit trail",
} as const;

export type ReleaseManualCheckKey = keyof typeof releaseManualCheckDefinitions;

export const requiredPilotDrillDefinitions = {
  verification_vendor_outage: "Verification vendor outage",
  report_spike: "Report spike",
  waitlist_only_mode: "Waitlist-only mode",
  worker_cron_stopped: "Worker / cron stopped",
  mistaken_invite_flood: "Mistaken invite flood",
  purge_backlog: "Purge backlog",
} as const;

export type PilotDrillKey = keyof typeof requiredPilotDrillDefinitions;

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
  approverName: string;
  startedAt: string;
  endedAt: string;
  correctUrlsConfirmed: boolean;
  correctLaunchModeConfirmed: boolean;
  expectedLaunchMode: string;
  observedLaunchMode: string | null;
  notes: string | null;
  evidenceLinks: string[];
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

export type PilotDrillRecord = {
  drillKey: PilotDrillKey;
  status: PilotDrillStatus;
  environmentLabel: string;
  operatorName: string;
  reviewerName: string;
  triggerMethod: string;
  observedState: string;
  actionTaken: string;
  recoveryConfirmed: string;
  evidenceLinks: string[];
  followUpNotes: string | null;
  recordedAt: string;
};

export type PilotDrillSummary = {
  totalRequired: number;
  completed: number;
  failed: number;
  missing: PilotDrillKey[];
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
};

export type ReleaseSignoffRecord = {
  schemaVersion: "phase_2_6";
  reviewer: string;
  environmentLabel: string;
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
  recordedAt: string;
};

export type ReleaseCohortActivationGate = {
  allowed: boolean;
  blockers: string[];
  staleAfterHours: number;
  latestSignoff: ReleaseSignoffRecord | null;
  drillSummary: PilotDrillSummary;
};

const DEFAULT_RECORD_DATE = new Date(0).toISOString();
const requiredManualCheckKeys = Object.keys(releaseManualCheckDefinitions) as ReleaseManualCheckKey[];
const requiredPilotDrillKeys = Object.keys(requiredPilotDrillDefinitions) as PilotDrillKey[];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function readString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length ? value.trim() : null;
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.map(readString).filter((item): item is string => item != null);
}

function readBoolean(value: unknown, fallback = false): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function readNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function readCheckStatus(value: unknown): ReleaseCheckStatus {
  return value === "passed" || value === "failed" || value === "skipped" || value === "not_run"
    ? value
    : "not_run";
}

function readRecommendation(value: unknown): ReleaseRecommendation {
  return value === "pilot_go" || value === "pilot_go_with_restrictions" || value === "no_go"
    ? value
    : "no_go";
}

function readHealthStatus(value: unknown): ReleaseHealthStatus {
  if (value === "green" || value === "yellow" || value === "red") {
    return value;
  }
  if (value === "healthy") {
    return "green";
  }
  if (value === "watch") {
    return "yellow";
  }
  if (value === "alert") {
    return "red";
  }
  return "red";
}

function readPilotDrillStatus(value: unknown): PilotDrillStatus {
  return value === "completed" || value === "failed" || value === "pending" ? value : "pending";
}

function defaultManualCheck(): ReleaseManualCheck {
  return {
    status: "not_run",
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
      name: readString(item.name) ?? "unknown",
      status: readCheckStatus(item.status),
      output: readString(item.output),
      required: readBoolean(item.required, true),
    }));
}

function readAttestation(value: unknown): ReleaseAttestationRecord {
  const record = isRecord(value) ? value : {};
  return {
    operatorName: readString(record.operatorName) ?? "unknown",
    approverName: readString(record.approverName) ?? "unknown",
    startedAt: readString(record.startedAt) ?? DEFAULT_RECORD_DATE,
    endedAt: readString(record.endedAt) ?? DEFAULT_RECORD_DATE,
    correctUrlsConfirmed: readBoolean(record.correctUrlsConfirmed),
    correctLaunchModeConfirmed: readBoolean(record.correctLaunchModeConfirmed),
    expectedLaunchMode: readString(record.expectedLaunchMode) ?? "unknown",
    observedLaunchMode: readString(record.observedLaunchMode),
    notes: readString(record.notes),
    evidenceLinks: readStringArray(record.evidenceLinks),
  };
}

function readProtectedWorkerHealth(value: unknown, fallbackNotes: string | null): ReleaseProtectedWorkerHealth {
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
    key: readString(value.key) ?? "unknown",
    label: readString(value.label) ?? "Unknown task",
    status: readHealthStatus(value.status),
    lastSuccessAt: readString(value.lastSuccessAt),
    lastAttemptAt: readString(value.lastAttemptAt),
    backlogCount: readNumber(value.backlogCount),
    errorCount: readNumber(value.errorCount),
    staleMinutes: value.staleMinutes == null ? null : readNumber(value.staleMinutes, 0),
    summary: readString(value.summary),
  };
}

function readProtectedHealth(value: unknown, legacy: { workerHealth?: unknown; cronHealth?: unknown }) {
  const record = isRecord(value) ? value : {};
  const workerLegacy = isRecord(legacy.workerHealth) ? legacy.workerHealth : {};
  const cronLegacy = isRecord(legacy.cronHealth) ? legacy.cronHealth : {};

  const worker = readProtectedWorkerHealth(
    {
      status: record.worker && isRecord(record.worker) ? record.worker.status : workerLegacy.status,
      notes: record.worker && isRecord(record.worker) ? record.worker.notes : workerLegacy.notes,
      summary: record.worker && isRecord(record.worker) ? record.worker.summary : null,
      lastHeartbeatAt: record.worker && isRecord(record.worker) ? record.worker.lastHeartbeatAt : null,
      lastProcessedJobAt: record.worker && isRecord(record.worker) ? record.worker.lastProcessedJobAt : null,
      backlogCount: record.worker && isRecord(record.worker) ? record.worker.backlogCount : 0,
      failedCount: record.worker && isRecord(record.worker) ? record.worker.failedCount : 0,
      oldestBacklogAgeMinutes:
        record.worker && isRecord(record.worker) ? record.worker.oldestBacklogAgeMinutes : null,
    },
    readString(workerLegacy.notes),
  );
  const cronRecord = isRecord(record.cron) ? record.cron : {};
  const cronTasks = Array.isArray(cronRecord.tasks)
    ? cronRecord.tasks.map(readProtectedCronTask).filter((item): item is ReleaseProtectedCronTask => item != null)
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
  if (!drillKey || !requiredPilotDrillKeys.includes(drillKey)) {
    return null;
  }

  return {
    drillKey,
    status: readPilotDrillStatus(value.status),
    environmentLabel: readString(value.environmentLabel) ?? "unknown",
    operatorName: readString(value.operatorName) ?? "unknown",
    reviewerName: readString(value.reviewerName) ?? "unknown",
    triggerMethod: readString(value.triggerMethod) ?? "unknown",
    observedState: readString(value.observedState) ?? "unknown",
    actionTaken: readString(value.actionTaken) ?? "unknown",
    recoveryConfirmed: readString(value.recoveryConfirmed) ?? "unknown",
    evidenceLinks: readStringArray(value.evidenceLinks),
    followUpNotes: readString(value.followUpNotes),
    recordedAt: readString(value.recordedAt) ?? DEFAULT_RECORD_DATE,
  };
}

function readRequiredDrills(value: unknown): PilotDrillSummary {
  const record = isRecord(value) ? value : {};
  const items = Array.isArray(record.items)
    ? record.items.map(readPilotDrill).filter((item): item is PilotDrillRecord => item != null)
    : [];
  const missing = Array.isArray(record.missing)
    ? record.missing.filter((item): item is PilotDrillKey => typeof item === "string" && requiredPilotDrillKeys.includes(item as PilotDrillKey))
    : requiredPilotDrillKeys.filter((key) => !items.some((item) => item.drillKey === key && item.status === "completed"));

  return {
    totalRequired: readNumber(record.totalRequired, requiredPilotDrillKeys.length),
    completed: readNumber(record.completed, items.filter((item) => item.status === "completed").length),
    failed: readNumber(record.failed, items.filter((item) => item.status === "failed").length),
    missing,
    items,
  };
}

function readPreflight(value: unknown): ReleasePreflightRecord {
  const record = isRecord(value) ? value : {};
  return {
    executedAt: readString(record.executedAt) ?? DEFAULT_RECORD_DATE,
    environmentTag: readString(record.environmentTag) ?? "unknown",
    expectedLaunchMode: readString(record.expectedLaunchMode) ?? "unknown",
    safeLiveTestingConfirmed: readBoolean(record.safeLiveTestingConfirmed),
    safeDatabaseConfirmed: readBoolean(record.safeDatabaseConfirmed),
    requiredEnvironment: readStringArray(record.requiredEnvironment),
    warnings: readStringArray(record.warnings),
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

  return {
    schemaVersion: "phase_2_6",
    reviewer: readString(value.reviewer) ?? "unknown",
    environmentLabel: readString(value.environmentLabel) ?? "unknown",
    commitSha: readString(value.commitSha) ?? "unknown",
    apiUrl: readString(value.apiUrl) ?? "unknown",
    webUrl: readString(value.webUrl) ?? "unknown",
    migrationVersion: readString(value.migrationVersion) ?? "unknown",
    attestation: readAttestation(value.attestation),
    workerHealth: {
      status: readHealthStatus(value.workerHealth && isRecord(value.workerHealth) ? value.workerHealth.status : protectedHealth.worker.status),
      notes: readString(value.workerHealth && isRecord(value.workerHealth) ? value.workerHealth.notes : protectedHealth.worker.notes),
      lastHeartbeatAt:
        readString(value.workerHealth && isRecord(value.workerHealth) ? value.workerHealth.lastHeartbeatAt : null) ??
        protectedHealth.worker.lastHeartbeatAt,
      lastProcessedJobAt:
        readString(value.workerHealth && isRecord(value.workerHealth) ? value.workerHealth.lastProcessedJobAt : null) ??
        protectedHealth.worker.lastProcessedJobAt,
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
      status: readHealthStatus(value.cronHealth && isRecord(value.cronHealth) ? value.cronHealth.status : protectedHealth.cron.status),
      notes: readString(value.cronHealth && isRecord(value.cronHealth) ? value.cronHealth.notes : protectedHealth.cron.notes),
      staleTaskCount:
        value.cronHealth && isRecord(value.cronHealth)
          ? readNumber(value.cronHealth.staleTaskCount, cronTasks.filter((task) => task.status !== "green").length)
          : cronTasks.filter((task) => task.status !== "green").length,
      taskCount:
        value.cronHealth && isRecord(value.cronHealth)
          ? readNumber(value.cronHealth.taskCount, cronTasks.length)
          : cronTasks.length,
    },
    protectedHealth,
    commands: readCommands(value.commands),
    manualChecks,
    requiredDrills: readRequiredDrills(value.requiredDrills),
    preflight: readPreflight(value.preflight),
    recommendation: readRecommendation(value.recommendation),
    summary: readString(value.summary),
    recordedAt: readString(value.recordedAt) ?? DEFAULT_RECORD_DATE,
  };
}

export function getReleaseSignoffStaleAfterHours(): number {
  const parsed = Number.parseInt(process.env.RELEASE_SIGNOFF_STALE_HOURS ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 24;
}

function listRequiredCommandFailures(record: ReleaseSignoffRecord): string[] {
  return record.commands
    .filter((command) => command.required && command.status !== "passed")
    .map((command) => `Required command did not pass: ${command.name}.`);
}

function listManualCheckFailures(record: ReleaseSignoffRecord): string[] {
  return requiredManualCheckKeys
    .filter((key) => record.manualChecks[key].status !== "passed")
    .map((key) => `${releaseManualCheckDefinitions[key]} is not attested as passed.`);
}

function hoursBetween(a: string, b = new Date().toISOString()): number | null {
  const start = new Date(a);
  const end = new Date(b);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return null;
  }
  return Number(((end.getTime() - start.getTime()) / (60 * 60 * 1000)).toFixed(2));
}

export function listReleaseSignoffBlockers(record: ReleaseSignoffRecord | null, nowIso = new Date().toISOString()) {
  if (!record) {
    return ["No recorded release signoff is attached to the active environment."];
  }

  const blockers: string[] = [];
  blockers.push(...listRequiredCommandFailures(record));
  blockers.push(...listManualCheckFailures(record));

  if (!record.attestation.correctUrlsConfirmed) {
    blockers.push("Attestation does not confirm the correct URLs were used.");
  }
  if (!record.attestation.correctLaunchModeConfirmed) {
    blockers.push("Attestation does not confirm the intended launch mode.");
  }
  if (!record.attestation.operatorName || record.attestation.operatorName === "unknown") {
    blockers.push("Named operator attestation is missing.");
  }
  if (!record.attestation.approverName || record.attestation.approverName === "unknown") {
    blockers.push("Named reviewer / approver attestation is missing.");
  }
  if (record.workerHealth.status === "red") {
    blockers.push("Protected worker health is red.");
  }
  if (record.cronHealth.status === "red") {
    blockers.push("Protected cron health is red.");
  }
  if (record.requiredDrills.missing.length) {
    blockers.push(
      `Required drills are missing evidence: ${record.requiredDrills.missing
        .map((key) => requiredPilotDrillDefinitions[key])
        .join(", ")}.`,
    );
  }
  if (record.requiredDrills.failed > 0) {
    blockers.push("At least one recorded drill failed.");
  }

  const ageHours = hoursBetween(record.recordedAt, nowIso);
  const staleAfterHours = getReleaseSignoffStaleAfterHours();
  if (ageHours != null && ageHours > staleAfterHours) {
    blockers.push(`Release signoff is stale (${ageHours}h old, limit ${staleAfterHours}h).`);
  }

  return blockers;
}

export async function recordReleaseSignoff(input: {
  actor: string;
  payload: ReleaseSignoffRecord;
  requestId?: string | null;
}) {
  const notes = input.requestId?.trim() ? `requestId=${input.requestId.trim()}` : undefined;
  return prisma.adminAudit.create({
    data: {
      actor: input.actor,
      action: "release.signoff.record",
      entityType: "release_signoff",
      entityId: `${input.payload.environmentLabel}:${input.payload.commitSha}`,
      after: input.payload as Prisma.InputJsonValue,
      notes,
    },
  });
}

export async function getLatestReleaseSignoffRecord(): Promise<ReleaseSignoffRecord | null> {
  const record = await prisma.adminAudit.findFirst({
    where: {
      action: "release.signoff.record",
      entityType: "release_signoff",
    },
    orderBy: { createdAt: "desc" },
    select: {
      after: true,
      createdAt: true,
    },
  });

  const parsed = parseReleaseSignoffRecord(record?.after ?? null);
  if (!parsed) {
    return null;
  }
  if (!parsed.recordedAt || parsed.recordedAt === DEFAULT_RECORD_DATE) {
    parsed.recordedAt = record?.createdAt.toISOString() ?? parsed.recordedAt;
  }
  return parsed;
}

export async function recordPilotDrillEvidence(input: {
  actor: string;
  payload: PilotDrillRecord;
  requestId?: string | null;
}) {
  const notes = input.requestId?.trim() ? `requestId=${input.requestId.trim()}` : undefined;
  return prisma.adminAudit.create({
    data: {
      actor: input.actor,
      action: "release.drill.record",
      entityType: "pilot_drill",
      entityId: input.payload.drillKey,
      after: input.payload as Prisma.InputJsonValue,
      notes,
    },
  });
}

export async function getLatestPilotDrillSummary(): Promise<PilotDrillSummary> {
  const records = await prisma.adminAudit.findMany({
    where: {
      action: "release.drill.record",
      entityType: "pilot_drill",
    },
    orderBy: { createdAt: "desc" },
    select: {
      entityId: true,
      after: true,
      createdAt: true,
    },
  });

  const latestByKey = new Map<PilotDrillKey, PilotDrillRecord>();

  for (const record of records) {
    const entityId = record.entityId as PilotDrillKey;
    if (latestByKey.has(entityId)) {
      continue;
    }
    if (!requiredPilotDrillKeys.includes(entityId)) {
      continue;
    }

    const parsed = readPilotDrill(record.after);
    if (!parsed) {
      continue;
    }
    if (!parsed.recordedAt || parsed.recordedAt === DEFAULT_RECORD_DATE) {
      parsed.recordedAt = record.createdAt.toISOString();
    }
    latestByKey.set(entityId, parsed);
  }

  const items = requiredPilotDrillKeys
    .map((key) => latestByKey.get(key))
    .filter((item): item is PilotDrillRecord => item != null);
  const missing = requiredPilotDrillKeys.filter((key) => latestByKey.get(key)?.status !== "completed");

  return {
    totalRequired: requiredPilotDrillKeys.length,
    completed: items.filter((item) => item.status === "completed").length,
    failed: items.filter((item) => item.status === "failed").length,
    missing,
    items,
  };
}

export async function getFirstCohortActivationGate(nowIso = new Date().toISOString()): Promise<ReleaseCohortActivationGate> {
  const [latestSignoff, drillSummary] = await Promise.all([
    getLatestReleaseSignoffRecord(),
    getLatestPilotDrillSummary(),
  ]);

  const blockers = listReleaseSignoffBlockers(latestSignoff, nowIso);
  if (!latestSignoff) {
    return {
      allowed: false,
      blockers,
      staleAfterHours: getReleaseSignoffStaleAfterHours(),
      latestSignoff,
      drillSummary,
    };
  }

  if (latestSignoff.recommendation !== "pilot_go") {
    blockers.push("Latest signoff is not a real go.");
  }

  if (drillSummary.missing.length) {
    blockers.push(
      `Pilot drills still missing completed evidence: ${drillSummary.missing
        .map((key) => requiredPilotDrillDefinitions[key])
        .join(", ")}.`,
    );
  }
  if (drillSummary.failed > 0) {
    blockers.push("At least one required pilot drill is marked failed.");
  }

  return {
    allowed: blockers.length === 0,
    blockers,
    staleAfterHours: getReleaseSignoffStaleAfterHours(),
    latestSignoff,
    drillSummary,
  };
}
