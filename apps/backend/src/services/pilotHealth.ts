import { Prisma, type RegionLaunchConfig } from "../prismaClient";

import { prisma } from "../db/prisma";
import { domainEventPublisherEnabled } from "./domainEventPublisher";
import { buildLaunchControlPreset, summarizePilotLaunchState } from "./launchControls";
import { buildMatchOpsAlerts } from "./matchOpsAlerts";
import { getRecentMatchSystemKpiHistory } from "./matchOperatingMetrics";
import { getFirstCohortActivationGate, getLatestReleaseSignoffRecord } from "./releaseSignoff";
import { getRetentionHealthSnapshot } from "./retentionOps";
import { getTrustFeatureStatuses } from "./trustRegistry";

type AlertStatus = "healthy" | "watch" | "alert";
type ReadinessStatus = "green" | "yellow" | "red";

type PilotHealthAlert = {
  key: string;
  title: string;
  status: AlertStatus;
  value: number;
  threshold: number;
  summary: string;
};

type WindowKpis = {
  invitesSent: number;
  invitesRedeemed: number;
  waitlistEntries: number;
  onboardingStarts: number;
  onboardingCompleted: number;
  onboardingCompletionRate: number | null;
  verificationStarts: number;
  verificationCompleted: number;
  verificationStartRate: number | null;
  verificationCompletionRate: number | null;
  reportsCreated: number;
  reportsEscalated: number;
  privacyExportRequests: number;
  deletionRequests: number;
};

type CronTaskHealth = {
  key: string;
  label: string;
  status: AlertStatus;
  lastSuccessAt: string | null;
  lastAttemptAt: string | null;
  backlogCount: number;
  errorCount: number;
  staleMinutes: number | null;
  summary: string;
};

type InviteBatchSummary = {
  id: string;
  name: string;
  source: string;
  createdAt: string;
  expiresAt: string | null;
  maxUses: number | null;
  redeemedCount: number;
  activeCount: number;
  createdByAdminId: string | null;
};

type WatchAbortTrigger = {
  key: string;
  title: string;
  status: AlertStatus;
  value: number;
  threshold: number;
  summary: string;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const ACTIVE_MODERATION_STATUSES = ["NEW", "OPEN", "REOPENED"] as const;

function parseThreshold(name: string, fallback: number): number {
  const parsed = Number(process.env[name]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function hoursAgo(hours: number): Date {
  return new Date(Date.now() - hours * 60 * 60 * 1000);
}

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * DAY_MS);
}

function startOfToday(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function toRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, unknown>;
}

function isMissingStorageError(error: unknown): boolean {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    (error.code === "P2021" || error.code === "P2022")
  ) {
    return true;
  }
  const record = toRecord(error);
  return record.code === "P2021" || record.code === "P2022";
}

function readLatencyMs(value: unknown): number | null {
  const metadata = toRecord(value);
  const latencyMs = metadata.latencyMs;
  return typeof latencyMs === "number" && Number.isFinite(latencyMs) ? latencyMs : null;
}

function readSource(value: unknown): "model" | "fallback" | null {
  const metadata = toRecord(value);
  const source = metadata.source;
  if (source === "model" || source === "fallback") {
    return source;
  }
  return null;
}

function maybeIso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

function ratio(numerator: number, denominator: number): number | null {
  if (!denominator) {
    return null;
  }
  return Number(((numerator / denominator) * 100).toFixed(2));
}

function median(values: number[]): number | null {
  if (!values.length) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return Number((((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2).toFixed(2));
  }
  return Number((sorted[middle] ?? 0).toFixed(2));
}

function ageMinutes(value: Date | null | undefined, now: Date): number | null {
  if (!value) {
    return null;
  }
  return Number(((now.getTime() - value.getTime()) / (60 * 1000)).toFixed(2));
}

function ageHours(value: Date | null | undefined, now: Date): number | null {
  if (!value) {
    return null;
  }
  return Number(((now.getTime() - value.getTime()) / (60 * 60 * 1000)).toFixed(2));
}

function buildAlert(
  key: string,
  title: string,
  value: number,
  watchThreshold: number,
  alertThreshold: number,
): PilotHealthAlert {
  const status: AlertStatus =
    value >= alertThreshold ? "alert" : value >= watchThreshold ? "watch" : "healthy";
  const threshold = status === "alert" ? alertThreshold : watchThreshold;
  const summary =
    status === "alert"
      ? `${title} is above the alert threshold.`
      : status === "watch"
        ? `${title} is above the watch threshold.`
        : `${title} is inside the healthy band.`;

  return {
    key,
    title,
    status,
    value,
    threshold,
    summary,
  };
}

function andWhere(...clauses: Prisma.UserWhereInput[]): Prisma.UserWhereInput {
  return {
    AND: clauses,
  };
}

function buildPilotScopeWhere(regionKey: string): Prisma.UserWhereInput {
  return {
    OR: [
      { launchRegionKey: regionKey },
      { launchRegionKey: null, launchMode: "IN_PILOT" },
      { launchRegionKey: null, inviteConsumedAt: { not: null } },
    ],
  };
}

export function buildPilotMatchableMemberWhere(regionKey: string): Prisma.UserWhereInput {
  return andWhere(buildPilotScopeWhere(regionKey), {
    intakeComplete: true,
    phoneVerified: true,
    selfieStatus: "approved",
  });
}

export function buildPilotNewMemberWhere(regionKey: string, now = new Date()): Prisma.UserWhereInput {
  const today = startOfToday(now);
  return andWhere(buildPilotMatchableMemberWhere(regionKey), {
    OR: [
      { launchCheckedAt: { gte: today } },
      { inviteConsumedAt: { gte: today } },
      { createdAt: { gte: today } },
    ],
  });
}

export async function getPilotActiveMemberCount(regionKey: string): Promise<number> {
  return prisma.user.count({
    where: buildPilotMatchableMemberWhere(regionKey),
  });
}

export async function getPilotNewMemberCountToday(regionKey: string, now = new Date()): Promise<number> {
  return prisma.user.count({
    where: buildPilotNewMemberWhere(regionKey, now),
  });
}

async function getConciergeMetrics(): Promise<{
  threads: number;
  backlogThreads: number;
  userMessages24h: number;
  assistantMessages24h: number;
  fallbackResponses24h: number;
  modelResponses24h: number;
  averageLatencyMs24h: number | null;
}> {
  try {
    const threads = await prisma.conversationThread.findMany({
      where: { kind: "concierge" },
      select: {
        id: true,
        messages: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            role: true,
            createdAt: true,
          },
        },
      },
    });

    const threadIds = threads.map((thread) => thread.id);
    if (!threadIds.length) {
      return {
        threads: 0,
        backlogThreads: 0,
        userMessages24h: 0,
        assistantMessages24h: 0,
        fallbackResponses24h: 0,
        modelResponses24h: 0,
        averageLatencyMs24h: null,
      };
    }

    const recentMessages = await prisma.conversationMessage.findMany({
      where: {
        threadId: { in: threadIds },
        createdAt: { gte: hoursAgo(24) },
      },
      select: {
        role: true,
        metadata: true,
      },
    });

    const assistantMessages = recentMessages.filter((message) => message.role === "assistant");
    const latencies = assistantMessages
      .map((message) => readLatencyMs(message.metadata))
      .filter((value): value is number => value != null);
    const fallbackResponses24h = assistantMessages.filter(
      (message) => readSource(message.metadata) === "fallback",
    ).length;
    const modelResponses24h = assistantMessages.filter(
      (message) => readSource(message.metadata) === "model",
    ).length;

    return {
      threads: threadIds.length,
      backlogThreads: threads.filter((thread) => thread.messages[0]?.role === "user").length,
      userMessages24h: recentMessages.filter((message) => message.role === "user").length,
      assistantMessages24h: assistantMessages.length,
      fallbackResponses24h,
      modelResponses24h,
      averageLatencyMs24h: latencies.length
        ? Math.round(latencies.reduce((sum, value) => sum + value, 0) / latencies.length)
        : null,
    };
  } catch (error) {
    if (isMissingStorageError(error)) {
      return {
        threads: 0,
        backlogThreads: 0,
        userMessages24h: 0,
        assistantMessages24h: 0,
        fallbackResponses24h: 0,
        modelResponses24h: 0,
        averageLatencyMs24h: null,
      };
    }
    throw error;
  }
}

async function getPilotWindowKpis(regionKey: string, since: Date): Promise<WindowKpis> {
  const pilotScopeWhere = buildPilotScopeWhere(regionKey);
  const onboardingStartsWhere = andWhere(pilotScopeWhere, { createdAt: { gte: since } });

  const [
    invitesSent,
    invitesRedeemed,
    waitlistEntries,
    onboardingStarts,
    onboardingCompleted,
    verificationStarts,
    verificationCompleted,
    reportsCreated,
    reportsEscalated,
    privacyExportRequests,
    deletionRequests,
  ] = await Promise.all([
    prisma.invite.count({ where: { createdAt: { gte: since } } }),
    prisma.user.count({
      where: {
        inviteConsumedAt: { gte: since },
      },
    }),
    prisma.waitlistEntry.count({
      where: {
        createdAt: { gte: since },
      },
    }),
    prisma.user.count({ where: onboardingStartsWhere }),
    prisma.user.count({
      where: andWhere(onboardingStartsWhere, { intakeComplete: true }),
    }),
    prisma.user.count({
      where: andWhere(onboardingStartsWhere, {
        OR: [
          { phoneVerified: true },
          { selfieUploadedAt: { not: null } },
          { faceCheckStatus: { not: "not_started" } },
          { idAgeCheckSessions: { some: { createdAt: { gte: since } } } },
        ],
      }),
    }),
    prisma.user.count({
      where: andWhere(onboardingStartsWhere, {
        phoneVerified: true,
        selfieStatus: "approved",
      }),
    }),
    prisma.report.count({
      where: {
        createdAt: { gte: since },
        reportedUser: {
          is: pilotScopeWhere,
        },
      },
    }),
    prisma.moderationCase.count({
      where: {
        createdAt: { gte: since },
        reportId: { not: null },
        subjectUser: {
          is: pilotScopeWhere,
        },
      },
    }),
    prisma.accountDataExportJob.count({
      where: {
        requestedAt: { gte: since },
      },
    }),
    prisma.accountDeletionRequest.count({
      where: {
        requestedAt: { gte: since },
      },
    }),
  ]);

  return {
    invitesSent,
    invitesRedeemed,
    waitlistEntries,
    onboardingStarts,
    onboardingCompleted,
    onboardingCompletionRate: ratio(onboardingCompleted, onboardingStarts),
    verificationStarts,
    verificationCompleted,
    verificationStartRate: ratio(verificationStarts, onboardingStarts),
    verificationCompletionRate: ratio(verificationCompleted, verificationStarts),
    reportsCreated,
    reportsEscalated,
    privacyExportRequests,
    deletionRequests,
  };
}

function readString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length ? value.trim() : null;
}

function readBoolean(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function readNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function readDate(value: unknown): Date | null {
  if (value instanceof Date) {
    return value;
  }
  if (typeof value !== "string") {
    return null;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function parseRegionFromAudit(value: unknown): Partial<RegionLaunchConfig> | null {
  const record = toRecord(value);
  const mode = readString(record.mode);
  if (!mode) {
    return null;
  }

  return {
    regionKey: readString(record.regionKey) ?? "unknown",
    name: readString(record.name) ?? "Unknown region",
    centerLat: readNumber(record.centerLat) ?? 0,
    centerLng: readNumber(record.centerLng) ?? 0,
    radiusMiles: readNumber(record.radiusMiles) ?? 0,
    mode: mode as RegionLaunchConfig["mode"],
    regionEnabled: readBoolean(record.regionEnabled) ?? true,
    admitsPaused: readBoolean(record.admitsPaused) ?? false,
    invitesPaused: readBoolean(record.invitesPaused) ?? false,
    newMemberDailyCap: readNumber(record.newMemberDailyCap),
    activeMemberCap: readNumber(record.activeMemberCap),
    fallbackMessage: readString(record.fallbackMessage),
    updatedAt: readDate(record.updatedAt) ?? new Date(0),
    updatedByAdminId: readString(record.updatedByAdminId),
    autoPromoteEnabled: readBoolean(record.autoPromoteEnabled) ?? false,
    promoteCriteriaJson: (record.promoteCriteriaJson ?? null) as Prisma.JsonValue | null,
    zipPrefixesJson: (record.zipPrefixesJson ?? null) as Prisma.JsonValue | null,
    pilotCitiesJson: (record.pilotCitiesJson ?? null) as Prisma.JsonValue | null,
  };
}

export async function getRecentLaunchChanges(
  region: RegionLaunchConfig,
  activeMembers: number,
  newMembersToday: number,
) {
  let audits: Awaited<ReturnType<typeof prisma.adminAudit.findMany>>;
  try {
    audits = await prisma.adminAudit.findMany({
      where: {
        entityType: "region_launch_config",
        entityId: region.regionKey,
        action: {
          in: ["launch.controls.update", "launch.mode.update", "launch.region.update", "launch.promote"],
        },
      },
      orderBy: { createdAt: "desc" },
      take: 10,
    });
  } catch (error) {
    if (isMissingStorageError(error)) {
      return [];
    }
    throw error;
  }

  return audits.map((entry) => {
    const parsedAfter = parseRegionFromAudit(entry.after);
    const effectiveMode = readString(toRecord(entry.after).effectiveMode);
    const summary = parsedAfter
      ? summarizePilotLaunchState(parsedAfter as RegionLaunchConfig, { activeMembers, newMembersToday })
      : null;

    return {
      id: entry.id,
      actor: entry.actor,
      action: entry.action,
      createdAt: entry.createdAt.toISOString(),
      rawMode: parsedAfter?.mode ?? null,
      effectiveMode: effectiveMode ?? summary?.effectiveMode ?? null,
      effectiveLabel: readString(toRecord(entry.after).effectiveLabel) ?? summary?.label ?? null,
      notes: entry.notes ?? null,
    };
  });
}

function isOpenCohortMode(mode: string | null | undefined): boolean {
  return mode === "invite_only_small_cohort" || mode === "invite_only_expanded" || mode === "public_open";
}

function deriveActivationStartedAt(currentMode: string, recentLaunchChanges: Awaited<ReturnType<typeof getRecentLaunchChanges>>) {
  if (!isOpenCohortMode(currentMode)) {
    return null;
  }

  let startedAt: string | null = null;
  for (const change of recentLaunchChanges) {
    if (isOpenCohortMode(change.effectiveMode)) {
      startedAt = change.createdAt;
      continue;
    }
    break;
  }

  return startedAt;
}

async function getRecentInviteBatches(): Promise<InviteBatchSummary[]> {
  const campaigns = await prisma.inviteCampaign.findMany({
    orderBy: { createdAt: "desc" },
    take: 5,
    include: {
      invites: {
        select: {
          id: true,
          maxUses: true,
          usesCount: true,
          expiresAt: true,
          revokedAt: true,
          createdByAdminId: true,
        },
      },
    },
  });

  return campaigns.map((campaign) => {
    const activeCount = campaign.invites.filter((invite) => !invite.revokedAt).length;
    const redeemedCount = campaign.invites.reduce((sum, invite) => sum + invite.usesCount, 0);
    const inviteMaxUses = campaign.invites.reduce((sum, invite) => sum + (invite.maxUses ?? 0), 0);
    const maxUses = campaign.maxUses ?? (inviteMaxUses > 0 ? inviteMaxUses : null);

    return {
      id: campaign.id,
      name: campaign.name,
      source: campaign.source,
      createdAt: campaign.createdAt.toISOString(),
      expiresAt: maybeIso(campaign.expiresAt),
      maxUses,
      redeemedCount,
      activeCount,
      createdByAdminId: campaign.invites[0]?.createdByAdminId ?? null,
    };
  });
}

function buildAbortTrigger(
  key: string,
  title: string,
  value: number,
  watchThreshold: number,
  alertThreshold: number,
  watchSummary: string,
  alertSummary: string,
): WatchAbortTrigger {
  const status: AlertStatus =
    value >= alertThreshold ? "alert" : value >= watchThreshold ? "watch" : "healthy";

  return {
    key,
    title,
    status,
    value,
    threshold: status === "alert" ? alertThreshold : watchThreshold,
    summary:
      status === "alert" ? alertSummary : status === "watch" ? watchSummary : `${title} is inside the healthy band.`,
  };
}

async function getWorkerHealth(now = new Date()) {
  const maxAttempts = parseThreshold("MAX_ATTEMPTS", 5);
  const warningBacklog = parseThreshold("EVENTS_PUBLISHER_BACKLOG_WARNING_COUNT", 10);
  const alertBacklog = parseThreshold("EVENTS_PUBLISHER_BACKLOG_ALERT_COUNT", 25);
  const warningStaleMinutes = parseThreshold("EVENTS_PUBLISHER_STALE_WARNING_MINUTES", 15);
  const alertStaleMinutes = parseThreshold("EVENTS_PUBLISHER_STALE_ALERT_MINUTES", 30);
  const warningFailedCount = parseThreshold("EVENTS_PUBLISHER_FAILED_WARNING_COUNT", 1);
  const alertFailedCount = parseThreshold("EVENTS_PUBLISHER_FAILED_ALERT_COUNT", 5);

  const [unpublishedCount, failedCount, oldestUnpublished, latestPublished, latestAttempt] = await Promise.all([
    prisma.domainEvent.count({
      where: { publishedAt: null },
    }),
    prisma.domainEvent.count({
      where: {
        publishedAt: null,
        OR: [{ attempts: { gte: maxAttempts } }, { lastError: { not: null } }],
      },
    }),
    prisma.domainEvent.findFirst({
      where: { publishedAt: null },
      orderBy: { createdAt: "asc" },
      select: {
        createdAt: true,
      },
    }),
    prisma.domainEvent.findFirst({
      where: { publishedAt: { not: null } },
      orderBy: { publishedAt: "desc" },
      select: {
        publishedAt: true,
      },
    }),
    prisma.domainEvent.findFirst({
      where: { lastAttemptAt: { not: null } },
      orderBy: { lastAttemptAt: "desc" },
      select: {
        lastAttemptAt: true,
      },
    }),
  ]);

  const enabled = domainEventPublisherEnabled();
  const oldestUnpublishedAgeMinutes = ageMinutes(oldestUnpublished?.createdAt ?? null, now);
  const reasons: string[] = [];
  let status: AlertStatus = "healthy";

  if (!enabled) {
    status = "alert";
    reasons.push("Background publisher is disabled.");
  }
  if (failedCount >= alertFailedCount) {
    status = "alert";
    reasons.push("Domain event failures are above the alert threshold.");
  } else if (failedCount >= warningFailedCount && status !== "alert") {
    status = "watch";
    reasons.push("Domain event failures need operator review.");
  }
  if (unpublishedCount >= alertBacklog) {
    status = "alert";
    reasons.push("Worker backlog is above the alert threshold.");
  } else if (unpublishedCount >= warningBacklog && status === "healthy") {
    status = "watch";
    reasons.push("Worker backlog is above the warning threshold.");
  }
  if ((oldestUnpublishedAgeMinutes ?? 0) >= alertStaleMinutes) {
    status = "alert";
    reasons.push("Oldest unpublished event is stale.");
  } else if ((oldestUnpublishedAgeMinutes ?? 0) >= warningStaleMinutes && status === "healthy") {
    status = "watch";
    reasons.push("Worker lag is approaching the stale threshold.");
  }

  return {
    enabled,
    status,
    summary:
      status === "alert"
        ? "Worker health is degraded."
        : status === "watch"
          ? "Worker health needs attention."
          : "Worker health is inside the healthy band.",
    reasons,
    unpublishedCount,
    failedCount,
    oldestUnpublishedAgeMinutes,
    lastHeartbeatAt: maybeIso(latestAttempt?.lastAttemptAt ?? null),
    lastProcessedJobAt: maybeIso(latestPublished?.publishedAt ?? null),
    latestPublishedAt: maybeIso(latestPublished?.publishedAt ?? null),
    latestAttemptAt: maybeIso(latestAttempt?.lastAttemptAt ?? null),
    thresholds: {
      warningBacklog,
      alertBacklog,
      warningStaleMinutes,
      alertStaleMinutes,
      warningFailedCount,
      alertFailedCount,
    },
  };
}

function buildCronTaskHealth(input: {
  key: string;
  label: string;
  intervalMinutes: number;
  lastSuccessAt: Date | null;
  lastAttemptAt: Date | null;
  backlogCount: number;
  errorCount: number;
}): CronTaskHealth {
  const staleMinutes = input.lastSuccessAt ? ageMinutes(input.lastSuccessAt, new Date()) : null;
  const watchStale = input.intervalMinutes * 2;
  const alertStale = input.intervalMinutes * 4;

  let status: AlertStatus = "healthy";
  if (!input.lastSuccessAt || (staleMinutes ?? 0) >= alertStale || input.errorCount > 0) {
    status = "alert";
  } else if ((staleMinutes ?? 0) >= watchStale || input.backlogCount > 0) {
    status = "watch";
  }

  return {
    key: input.key,
    label: input.label,
    status,
    lastSuccessAt: maybeIso(input.lastSuccessAt),
    lastAttemptAt: maybeIso(input.lastAttemptAt),
    backlogCount: input.backlogCount,
    errorCount: input.errorCount,
    staleMinutes,
    summary:
      status === "alert"
        ? `${input.label} is stale or failing.`
        : status === "watch"
          ? `${input.label} is aging or building backlog.`
          : `${input.label} is fresh.`,
  };
}

function worstStatus(statuses: AlertStatus[]): AlertStatus {
  if (statuses.includes("alert")) {
    return "alert";
  }
  if (statuses.includes("watch")) {
    return "watch";
  }
  return "healthy";
}

export async function getPilotHealthSnapshot(region: RegionLaunchConfig) {
  const now = new Date();
  const last24h = hoursAgo(24);
  const last7d = daysAgo(7);

  const [waitlistTotal, activeInviteCandidates, invitesCreated, invitesRedeemed] = await Promise.all([
    prisma.waitlistEntry.count(),
    prisma.invite.findMany({
      where: {
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      select: {
        maxUses: true,
        usesCount: true,
      },
    }),
    prisma.invite.count(),
    prisma.invite.count({
      where: {
        usesCount: { gt: 0 },
      },
    }),
  ]);
  const activeInvites = activeInviteCandidates.filter(
    (invite) => invite.maxUses == null || invite.usesCount < invite.maxUses,
  ).length;

  const pilotScopeWhere = buildPilotScopeWhere(region.regionKey);
  const [usersInScope, activeMembers, newMembersToday, intakeComplete, phoneVerified, selfieApproved, rcfaCompleted] =
    await Promise.all([
      prisma.user.count({ where: pilotScopeWhere }),
      getPilotActiveMemberCount(region.regionKey),
      getPilotNewMemberCountToday(region.regionKey, now),
      prisma.user.count({
        where: andWhere(pilotScopeWhere, { intakeComplete: true }),
      }),
      prisma.user.count({
        where: andWhere(pilotScopeWhere, {
          intakeComplete: true,
          phoneVerified: true,
        }),
      }),
      prisma.user.count({
        where: andWhere(pilotScopeWhere, {
          intakeComplete: true,
          phoneVerified: true,
          selfieStatus: "approved",
        }),
      }),
      prisma.user.count({
        where: andWhere(pilotScopeWhere, { rcfaStatus: "COMPLETED" }),
      }),
    ]);

  const [
    moderationOpenCases,
    moderationCasesLast7d,
    reportsLast7d,
    moderationSeverityLow,
    moderationSeverityMedium,
    moderationSeverityHigh,
    moderationSeverityCritical,
    reportsEscalated24h,
    reportsEscalated7d,
  ] = await Promise.all([
    prisma.moderationCase.findMany({
      where: {
        status: { in: [...ACTIVE_MODERATION_STATUSES] },
        subjectUser: { is: pilotScopeWhere },
      },
      select: {
        createdAt: true,
        slaDueAt: true,
        severity: true,
      },
    }),
    prisma.moderationCase.count({
      where: {
        createdAt: { gte: last7d },
        subjectUser: { is: pilotScopeWhere },
      },
    }),
    prisma.report.count({
      where: {
        createdAt: { gte: last7d },
        reportedUser: { is: pilotScopeWhere },
      },
    }),
    prisma.moderationCase.count({
      where: {
        severity: "LOW",
        status: { in: [...ACTIVE_MODERATION_STATUSES] },
        subjectUser: { is: pilotScopeWhere },
      },
    }),
    prisma.moderationCase.count({
      where: {
        severity: "MEDIUM",
        status: { in: [...ACTIVE_MODERATION_STATUSES] },
        subjectUser: { is: pilotScopeWhere },
      },
    }),
    prisma.moderationCase.count({
      where: {
        severity: "HIGH",
        status: { in: [...ACTIVE_MODERATION_STATUSES] },
        subjectUser: { is: pilotScopeWhere },
      },
    }),
    prisma.moderationCase.count({
      where: {
        severity: "CRITICAL",
        status: { in: [...ACTIVE_MODERATION_STATUSES] },
        subjectUser: { is: pilotScopeWhere },
      },
    }),
    prisma.moderationCase.count({
      where: {
        createdAt: { gte: last24h },
        reportId: { not: null },
        subjectUser: { is: pilotScopeWhere },
      },
    }),
    prisma.moderationCase.count({
      where: {
        createdAt: { gte: last7d },
        reportId: { not: null },
        subjectUser: { is: pilotScopeWhere },
      },
    }),
  ]);

  const openCases = moderationOpenCases.length;
  const urgentModerationCases = moderationOpenCases.filter((item) =>
    item.severity === "HIGH" || item.severity === "CRITICAL",
  ).length;
  const medianCaseAgeHours = median(
    moderationOpenCases
      .map((item) => ageHours(item.createdAt, now))
      .filter((value): value is number => value != null),
  );
  const slaBreaches = moderationOpenCases.filter(
    (item) => item.slaDueAt && item.slaDueAt.getTime() <= now.getTime(),
  ).length;

  const [
    stakeIntentActive,
    dateStakeReleasedBoth7d,
    dateStakeFailed7d,
    recentRejectedSelfies,
    recentFaceCheckFailures,
    recentIdAgeFailures,
  ] = await Promise.all([
    prisma.stakeIntent.count({
      where: {
        status: { in: ["pending_approval", "authorized"] },
      },
    }),
    prisma.dateStake.count({
      where: {
        status: "released_both",
        updatedAt: { gte: last7d },
      },
    }),
    prisma.dateStake.count({
      where: {
        OR: [
          { status: { in: ["released_one", "failed"] } },
          { ruleOutcome: { in: ["one_show", "grace_cancel", "cancelled"] } },
        ],
        updatedAt: { gte: last7d },
      },
    }),
    prisma.user.count({
      where: {
        selfieStatus: "rejected",
        selfieLastCheckedAt: { gte: last7d },
      },
    }),
    prisma.faceCheckAttempt.count({
      where: {
        status: "failed",
        createdAt: { gte: last7d },
      },
    }),
    prisma.idAgeCheckSession.count({
      where: {
        completedAt: { gte: last7d },
        ageVerified: false,
      },
    }),
  ]);
  const verificationFailures7d = recentRejectedSelfies + recentFaceCheckFailures + recentIdAgeFailures;

  const [
    window24h,
    window7d,
    trust,
    retention,
    concierge,
    matchTrend,
    workerHealth,
    latestSignoff,
    recentLaunchChanges,
    latestPilotKpi,
    activationGate,
    recentInviteBatches,
  ] =
    await Promise.all([
      getPilotWindowKpis(region.regionKey, last24h),
      getPilotWindowKpis(region.regionKey, last7d),
      Promise.resolve(getTrustFeatureStatuses(process.env)),
      getRetentionHealthSnapshot(),
      getConciergeMetrics(),
      getRecentMatchSystemKpiHistory({ limit: 7, ensureCoverage: true }),
      getWorkerHealth(now),
      getLatestReleaseSignoffRecord(),
      getRecentLaunchChanges(region, activeMembers, newMembersToday),
      prisma.pilotKpiDaily.findFirst({
        where: { regionKey: region.regionKey },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      }),
      getFirstCohortActivationGate(),
      getRecentInviteBatches(),
    ]);

  const latestMatch = matchTrend[0] ?? null;
  const matchOps = buildMatchOpsAlerts(latestMatch);
  const launch = summarizePilotLaunchState(region, { activeMembers, newMembersToday });
  const activationStartedAt = deriveActivationStartedAt(launch.effectiveMode, recentLaunchChanges);
  const trustModeCounts = {
    manualReviewOnly: trust.filter((item) => item.mode === "manual_review_only").length,
    degraded: trust.filter((item) => item.health === "degraded").length,
    disabled: trust.filter((item) => item.health === "disabled").length,
  };

  const cronTasks: CronTaskHealth[] = [
    buildCronTaskHealth({
      key: "pilot_kpi_refresh",
      label: "Pilot KPI refresh",
      intervalMinutes: Math.round(parseThreshold("PILOT_KPI_REFRESH_MS", 6 * 60 * 60 * 1000) / 60_000),
      lastSuccessAt: latestPilotKpi?.createdAt ?? null,
      lastAttemptAt: latestPilotKpi?.createdAt ?? null,
      backlogCount: 0,
      errorCount: 0,
    }),
    buildCronTaskHealth({
      key: "match_metrics_refresh",
      label: "Match metrics refresh",
      intervalMinutes: Math.round(parseThreshold("MATCH_METRICS_REFRESH_MS", 60 * 60 * 1000) / 60_000),
      lastSuccessAt: latestMatch?.computedAt ?? null,
      lastAttemptAt: latestMatch?.computedAt ?? null,
      backlogCount: 0,
      errorCount: 0,
    }),
    buildCronTaskHealth({
      key: "account_deletion_processing",
      label: "Account deletion processing",
      intervalMinutes: Math.round(parseThreshold("ACCOUNT_DELETION_CRON_MS", 60 * 60 * 1000) / 60_000),
      lastSuccessAt:
        retention.latestJobs.accountDeletion?.status === "SUCCEEDED"
          ? readDate(retention.latestJobs.accountDeletion.completedAt)
          : null,
      lastAttemptAt: readDate(retention.latestJobs.accountDeletion?.startedAt ?? null),
      backlogCount: retention.dueCounts.pendingDeletionRequests + retention.dueCounts.blockedDeletionRequests,
      errorCount: retention.latestJobs.accountDeletion?.status === "FAILED" ? 1 : 0,
    }),
    buildCronTaskHealth({
      key: "sensitive_artifact_purge",
      label: "Sensitive artifact purge",
      intervalMinutes: Math.round(parseThreshold("SENSITIVE_ARTIFACT_PURGE_MS", 60 * 60 * 1000) / 60_000),
      lastSuccessAt:
        retention.latestJobs.purge?.status === "SUCCEEDED" ? readDate(retention.latestJobs.purge.completedAt) : null,
      lastAttemptAt: readDate(retention.latestJobs.purge?.startedAt ?? null),
      backlogCount:
        retention.dueCounts.chemistryPhotosDue +
        retention.dueCounts.faceCheckMediaDue +
        retention.dueCounts.selfieSessionsDue +
        retention.dueCounts.exportsDue,
      errorCount: retention.latestJobs.purge?.status === "FAILED" ? 1 : 0,
    }),
  ];
  const cronStatus = worstStatus(cronTasks.map((task) => task.status));
  const cronReasons = cronTasks.filter((task) => task.status !== "healthy").map((task) => task.summary);
  const smokeStatus: ReadinessStatus = latestSignoff
    ? latestSignoff.commands.every((command) => command.status === "passed")
      ? latestSignoff.recommendation === "pilot_go"
        ? "green"
        : "yellow"
      : "red"
    : "red";

  const alerts: PilotHealthAlert[] = [
    buildAlert(
      "report_spike",
      "Reports in last 7 days",
      reportsLast7d,
      parseThreshold("REPORT_SPIKE_WARNING_COUNT", 10),
      parseThreshold("REPORT_SPIKE_ALERT_COUNT", 20),
    ),
    buildAlert(
      "verification_failure_spike",
      "Verification failures in last 7 days",
      verificationFailures7d,
      parseThreshold("VERIFICATION_FAILURE_SPIKE_THRESHOLD", 10),
      parseThreshold("VERIFICATION_FAILURE_SPIKE_ALERT_THRESHOLD", 20),
    ),
    buildAlert(
      "concierge_backlog",
      "Concierge backlog threads",
      concierge.backlogThreads,
      parseThreshold("CONCIERGE_BACKLOG_WARNING_COUNT", 5),
      parseThreshold("CONCIERGE_BACKLOG_ALERT_COUNT", 10),
    ),
    buildAlert(
      "stake_failures",
      "Stake/date failures in last 7 days",
      dateStakeFailed7d,
      parseThreshold("STAKE_FAILURE_SPIKE_THRESHOLD", 5),
      parseThreshold("STAKE_FAILURE_SPIKE_ALERT_THRESHOLD", 10),
    ),
    buildAlert(
      "purge_backlog",
      "Artifacts due for purge",
      retention.dueCounts.chemistryPhotosDue +
        retention.dueCounts.faceCheckMediaDue +
        retention.dueCounts.selfieSessionsDue,
      parseThreshold("PURGE_BACKLOG_WARNING_COUNT", 25),
      parseThreshold("PURGE_BACKLOG_ALERT_COUNT", 50),
    ),
  ];
  const watchAbortTriggers: WatchAbortTrigger[] = [
    buildAbortTrigger(
      "worker_backlog",
      "Worker backlog",
      workerHealth.unpublishedCount,
      parseThreshold("EVENTS_PUBLISHER_BACKLOG_WARNING_COUNT", 10),
      parseThreshold("EVENTS_PUBLISHER_BACKLOG_ALERT_COUNT", 25),
      "Worker backlog needs operator attention before expansion.",
      "Worker backlog crossed the abort threshold.",
    ),
    buildAbortTrigger(
      "report_spike",
      "Reports escalated in 24h",
      window24h.reportsEscalated,
      parseThreshold("PILOT_ABORT_REPORT_SPIKE_WARNING", 3),
      parseThreshold("PILOT_ABORT_REPORT_SPIKE_ALERT", 5),
      "Report volume is rising and should be reviewed before expanding the pilot.",
      "Report volume crossed the pilot abort threshold.",
    ),
    buildAbortTrigger(
      "moderation_sla_breach",
      "Moderation SLA breaches",
      slaBreaches,
      parseThreshold("PILOT_ABORT_MODERATION_SLA_WARNING", 1),
      parseThreshold("PILOT_ABORT_MODERATION_SLA_ALERT", 3),
      "Moderation SLA breaches need watch coverage.",
      "Moderation SLA breaches crossed the pilot abort threshold.",
    ),
    buildAbortTrigger(
      "privacy_pipeline_backlog",
      "Privacy pipeline backlog",
      retention.dueCounts.pendingDeletionRequests + retention.dueCounts.blockedDeletionRequests,
      parseThreshold("PILOT_ABORT_PRIVACY_BACKLOG_WARNING", 2),
      parseThreshold("PILOT_ABORT_PRIVACY_BACKLOG_ALERT", 5),
      "Privacy backlog is rising and should be reviewed before expansion.",
      "Privacy backlog crossed the pilot abort threshold.",
    ),
  ];

  const readinessReasons: string[] = [];
  let readinessStatus: ReadinessStatus = "green";
  let recommendation = latestSignoff?.recommendation ?? "no_go";

  if (!latestSignoff) {
    readinessStatus = "red";
    readinessReasons.push("No recorded release signoff is attached to the active environment.");
    recommendation = "no_go";
  }
  if (workerHealth.status === "alert") {
    readinessStatus = "red";
    readinessReasons.push("Worker health is degraded.");
  } else if (workerHealth.status === "watch" && readinessStatus !== "red") {
    readinessStatus = "yellow";
    readinessReasons.push("Worker backlog needs attention.");
  }
  if (cronStatus === "alert") {
    readinessStatus = "red";
    readinessReasons.push("Cron freshness or backlog is degraded.");
  } else if (cronStatus === "watch" && readinessStatus === "green") {
    readinessStatus = "yellow";
    readinessReasons.push("Cron health needs attention.");
  }
  if (alerts.some((alert) => alert.status === "alert") && readinessStatus !== "red") {
    readinessStatus = "yellow";
    readinessReasons.push("One or more pilot alerts are in alert state.");
  }
  if (trustModeCounts.degraded > 0 && readinessStatus === "green") {
    readinessStatus = "yellow";
    readinessReasons.push("At least one trust-sensitive feature is degraded.");
  }
  if (latestSignoff?.recommendation === "pilot_go_with_restrictions" && readinessStatus === "green") {
    readinessStatus = "yellow";
    readinessReasons.push("Latest signoff requires rollout restrictions.");
  }
  if (latestSignoff?.recommendation === "no_go") {
    readinessStatus = "red";
    readinessReasons.push("Latest signoff explicitly recommends no-go.");
  }
  if (!activationGate.allowed) {
    readinessStatus = "red";
    readinessReasons.push(...activationGate.blockers);
  }

  const watchFreezeRecommended = watchAbortTriggers.some((trigger) => trigger.status === "alert");
  const currentWatchWindow = !activationStartedAt
    ? "pre_activation"
    : (() => {
        const elapsedHours = ageHours(readDate(activationStartedAt), now) ?? 0;
        if (elapsedHours < 24) {
          return "day_0";
        }
        if (elapsedHours < 72) {
          return "hour_24_to_72";
        }
        return "post_72h";
      })();

  return {
    generatedAt: now.toISOString(),
    readiness: {
      status: readinessStatus,
      recommendation,
      reasons: readinessReasons,
    },
    region: {
      regionKey: region.regionKey,
      name: region.name,
      mode: region.mode,
      regionEnabled: region.regionEnabled,
      admitsPaused: region.admitsPaused,
      invitesPaused: region.invitesPaused,
      newMemberDailyCap: region.newMemberDailyCap,
      activeMemberCap: region.activeMemberCap,
      fallbackMessage: region.fallbackMessage,
      effectiveMode: launch.effectiveMode,
      effectiveLabel: launch.label,
    },
    launch: {
      effectiveMode: launch.effectiveMode,
      effectiveLabel: launch.label,
      admissionsOpen: launch.admissionsOpen,
      invitesOpen: launch.invitesOpen,
      activationStartedAt,
      reasons: launch.reasons,
      recentChanges: recentLaunchChanges,
      suggestedPresets: [
        buildLaunchControlPreset(region, "internal_only"),
        buildLaunchControlPreset(region, "invite_only_small_cohort"),
        buildLaunchControlPreset(region, "invite_only_expanded"),
        buildLaunchControlPreset(region, "waitlist_only"),
        buildLaunchControlPreset(region, "pilot_paused"),
      ],
    },
    kpis: {
      last24h: window24h,
      last7d: window7d,
    },
    waitlist: {
      total: waitlistTotal,
      last24h: window24h.waitlistEntries,
      last7d: window7d.waitlistEntries,
    },
    invites: {
      created: invitesCreated,
      redeemed: invitesRedeemed,
      active: activeInvites,
      last24h: window24h.invitesSent,
      last7d: window7d.invitesSent,
      redeemedLast24h: window24h.invitesRedeemed,
      redeemedLast7d: window7d.invitesRedeemed,
    },
    cohort: {
      currentTargetSize: region.activeMemberCap ?? launch.thresholds.smallCohortCap,
      maxBatchInvites: parseThreshold("PILOT_INVITE_BATCH_MAX", 25),
      activationGate,
      recentBatches: recentInviteBatches,
    },
    members: {
      usersInScope,
      active: activeMembers,
      newToday: newMembersToday,
      onboardingStarts24h: window24h.onboardingStarts,
      onboardingStarts7d: window7d.onboardingStarts,
    },
    verificationFunnel: {
      intakeComplete,
      phoneVerified,
      selfieApproved,
      rcfaCompleted,
      matchable: activeMembers,
      verificationStarts24h: window24h.verificationStarts,
      verificationStarts7d: window7d.verificationStarts,
      verificationCompleted24h: window24h.verificationCompleted,
      verificationCompleted7d: window7d.verificationCompleted,
    },
    trust,
    trustSummary: {
      manualReviewOnly: trustModeCounts.manualReviewOnly,
      degraded: trustModeCounts.degraded,
      disabled: trustModeCounts.disabled,
    },
    moderation: {
      openCases,
      urgentCases: urgentModerationCases,
      casesLast7d: moderationCasesLast7d,
      reportsLast7d,
      reportsEscalated24h,
      reportsEscalated7d,
      medianOpenCaseAgeHours: medianCaseAgeHours,
      slaBreaches,
      severityMix: {
        low: moderationSeverityLow,
        medium: moderationSeverityMedium,
        high: moderationSeverityHigh,
        critical: moderationSeverityCritical,
      },
    },
    concierge,
    matchFlow: {
      latest: latestMatch
        ? {
            ...latestMatch,
            date: latestMatch.date.toISOString(),
            computedAt: latestMatch.computedAt.toISOString(),
          }
        : null,
      trend: matchTrend.map((snapshot) => ({
        ...snapshot,
        date: snapshot.date.toISOString(),
        computedAt: snapshot.computedAt.toISOString(),
      })),
      derivedRates: matchOps.derivedRates,
      alerts: matchOps.alerts,
    },
    stakes: {
      activeIntents: stakeIntentActive,
      releasedBothLast7d: dateStakeReleasedBoth7d,
      failedLast7d: dateStakeFailed7d,
    },
    privacy: retention,
    operations: {
      worker: workerHealth,
      cron: {
        status: cronStatus,
        summary:
          cronStatus === "alert"
            ? "Cron health is degraded."
            : cronStatus === "watch"
              ? "Cron health needs attention."
              : "Cron health is inside the healthy band.",
        reasons: cronReasons,
        tasks: cronTasks,
      },
      smoke: {
        status: smokeStatus,
        latest: latestSignoff,
      },
    },
    watchMode: {
      activationStartedAt,
      currentWindow: currentWatchWindow,
      freezeRecommended: watchFreezeRecommended,
      ownerFields: {
        launchOwner: readString(process.env.PILOT_WATCH_OWNER),
        moderationOwner: readString(process.env.PILOT_WATCH_MODERATION_OWNER),
        privacyOwner: readString(process.env.PILOT_WATCH_PRIVACY_OWNER),
      },
      abortThresholds: watchAbortTriggers,
    },
    alerts,
  };
}
