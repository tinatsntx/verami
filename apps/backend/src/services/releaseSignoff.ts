import { Prisma } from "../prismaClient";

import { prisma } from "../db/prisma";

export type ReleaseCheckStatus = "passed" | "failed" | "skipped" | "not_run";
export type ReleaseRecommendation = "pilot_go" | "pilot_go_with_restrictions" | "no_go";

export type ReleaseCommandResult = {
  name: string;
  status: ReleaseCheckStatus;
  output: string | null;
};

export type ReleaseManualCheckMap = {
  reportToModeration: ReleaseCheckStatus;
  moderationVisible: ReleaseCheckStatus;
  privacyExport: ReleaseCheckStatus;
  deletionPath: ReleaseCheckStatus;
  launchModeChange: ReleaseCheckStatus;
  trustModeTruthfulness: ReleaseCheckStatus;
};

export type ReleaseSignoffRecord = {
  reviewer: string;
  environmentLabel: string;
  commitSha: string;
  apiUrl: string;
  webUrl: string;
  migrationVersion: string;
  workerHealth: {
    status: "green" | "yellow" | "red";
    notes: string | null;
  };
  cronHealth: {
    status: "green" | "yellow" | "red";
    notes: string | null;
  };
  commands: ReleaseCommandResult[];
  manualChecks: ReleaseManualCheckMap;
  recommendation: ReleaseRecommendation;
  summary: string | null;
  recordedAt: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function readCheckStatus(value: unknown): ReleaseCheckStatus {
  return value === "passed" || value === "failed" || value === "skipped" || value === "not_run"
    ? value
    : "not_run";
}

function readString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length ? value.trim() : null;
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
    }));
}

function readManualChecks(value: unknown): ReleaseManualCheckMap {
  const record = isRecord(value) ? value : {};
  return {
    reportToModeration: readCheckStatus(record.reportToModeration),
    moderationVisible: readCheckStatus(record.moderationVisible),
    privacyExport: readCheckStatus(record.privacyExport),
    deletionPath: readCheckStatus(record.deletionPath),
    launchModeChange: readCheckStatus(record.launchModeChange),
    trustModeTruthfulness: readCheckStatus(record.trustModeTruthfulness),
  };
}

function readRecommendation(value: unknown): ReleaseRecommendation {
  return value === "pilot_go" || value === "pilot_go_with_restrictions" || value === "no_go"
    ? value
    : "no_go";
}

export function parseReleaseSignoffRecord(value: unknown): ReleaseSignoffRecord | null {
  if (!isRecord(value)) {
    return null;
  }

  const workerHealth = isRecord(value.workerHealth) ? value.workerHealth : {};
  const cronHealth = isRecord(value.cronHealth) ? value.cronHealth : {};

  return {
    reviewer: readString(value.reviewer) ?? "unknown",
    environmentLabel: readString(value.environmentLabel) ?? "unknown",
    commitSha: readString(value.commitSha) ?? "unknown",
    apiUrl: readString(value.apiUrl) ?? "unknown",
    webUrl: readString(value.webUrl) ?? "unknown",
    migrationVersion: readString(value.migrationVersion) ?? "unknown",
    workerHealth: {
      status:
        workerHealth.status === "green" || workerHealth.status === "yellow" || workerHealth.status === "red"
          ? workerHealth.status
          : "red",
      notes: readString(workerHealth.notes),
    },
    cronHealth: {
      status:
        cronHealth.status === "green" || cronHealth.status === "yellow" || cronHealth.status === "red"
          ? cronHealth.status
          : "red",
      notes: readString(cronHealth.notes),
    },
    commands: readCommands(value.commands),
    manualChecks: readManualChecks(value.manualChecks),
    recommendation: readRecommendation(value.recommendation),
    summary: readString(value.summary),
    recordedAt: readString(value.recordedAt) ?? new Date(0).toISOString(),
  };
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
  if (!parsed.recordedAt || parsed.recordedAt === new Date(0).toISOString()) {
    parsed.recordedAt = record?.createdAt.toISOString() ?? parsed.recordedAt;
  }
  return parsed;
}
