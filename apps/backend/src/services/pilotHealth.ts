import { Prisma, type RegionLaunchConfig } from "../prismaClient";

import { prisma } from "../db/prisma";
import { buildMatchOpsAlerts } from "./matchOpsAlerts";
import { getRecentMatchSystemKpiHistory } from "./matchOperatingMetrics";
import { getRetentionHealthSnapshot } from "./retentionOps";
import { getTrustFeatureStatuses } from "./trustRegistry";

type AlertStatus = "healthy" | "watch" | "alert";

type PilotHealthAlert = {
  key: string;
  title: string;
  status: AlertStatus;
  value: number;
  threshold: number;
  summary: string;
};

const DAY_MS = 24 * 60 * 60 * 1000;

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
  return {
    AND: [
      buildPilotScopeWhere(regionKey),
      {
        intakeComplete: true,
        phoneVerified: true,
        selfieStatus: "approved",
      },
    ],
  };
}

export function buildPilotNewMemberWhere(regionKey: string, now = new Date()): Prisma.UserWhereInput {
  const today = startOfToday(now);
  return {
    AND: [
      buildPilotMatchableMemberWhere(regionKey),
      {
        OR: [
          { launchCheckedAt: { gte: today } },
          { inviteConsumedAt: { gte: today } },
          { createdAt: { gte: today } },
        ],
      },
    ],
  };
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
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === "P2021" || error.code === "P2022")
    ) {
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

export async function getPilotHealthSnapshot(region: RegionLaunchConfig) {
  const [waitlistTotal, waitlistLast7d, invitesCreated, invitesRedeemed, activeInviteCandidates] = await Promise.all([
    prisma.waitlistEntry.count(),
    prisma.waitlistEntry.count({
      where: {
        createdAt: { gte: daysAgo(7) },
      },
    }),
    prisma.invite.count(),
    prisma.invite.count({
      where: {
        usesCount: { gt: 0 },
      },
    }),
    prisma.invite.findMany({
      where: {
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      select: {
        maxUses: true,
        usesCount: true,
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
      getPilotNewMemberCountToday(region.regionKey),
      prisma.user.count({
        where: {
          ...pilotScopeWhere,
          intakeComplete: true,
        },
      }),
      prisma.user.count({
        where: {
          ...pilotScopeWhere,
          intakeComplete: true,
          phoneVerified: true,
        },
      }),
      prisma.user.count({
        where: {
          ...pilotScopeWhere,
          intakeComplete: true,
          phoneVerified: true,
          selfieStatus: "approved",
        },
      }),
      prisma.user.count({
        where: {
          ...pilotScopeWhere,
          rcfaStatus: "COMPLETED",
        },
      }),
    ]);

  const [
    openModerationCases,
    urgentModerationCases,
    moderationCasesLast7d,
    reportsLast7d,
    moderationSeverityLow,
    moderationSeverityMedium,
    moderationSeverityHigh,
    moderationSeverityCritical,
  ] = await Promise.all([
    prisma.moderationCase.count({
      where: {
        status: { in: ["NEW", "OPEN", "REOPENED"] },
      },
    }),
    prisma.moderationCase.count({
      where: {
        status: { in: ["NEW", "OPEN", "REOPENED"] },
        severity: { in: ["HIGH", "CRITICAL"] },
      },
    }),
    prisma.moderationCase.count({
      where: {
        createdAt: { gte: daysAgo(7) },
      },
    }),
    prisma.report.count({
      where: {
        createdAt: { gte: daysAgo(7) },
      },
    }),
    prisma.moderationCase.count({ where: { severity: "LOW", status: { in: ["NEW", "OPEN", "REOPENED"] } } }),
    prisma.moderationCase.count({ where: { severity: "MEDIUM", status: { in: ["NEW", "OPEN", "REOPENED"] } } }),
    prisma.moderationCase.count({ where: { severity: "HIGH", status: { in: ["NEW", "OPEN", "REOPENED"] } } }),
    prisma.moderationCase.count({ where: { severity: "CRITICAL", status: { in: ["NEW", "OPEN", "REOPENED"] } } }),
  ]);

  const [stakeIntentActive, dateStakeReleasedBoth7d, dateStakeFailed7d, recentRejectedSelfies, recentFaceCheckFailures, recentIdAgeFailures] = await Promise.all([
    prisma.stakeIntent.count({
      where: {
        status: { in: ["pending_approval", "authorized"] },
      },
    }),
    prisma.dateStake.count({
      where: {
        status: "released_both",
        updatedAt: { gte: daysAgo(7) },
      },
    }),
    prisma.dateStake.count({
      where: {
        OR: [
          { status: { in: ["released_one", "failed"] } },
          { ruleOutcome: { in: ["one_show", "grace_cancel", "cancelled"] } },
        ],
        updatedAt: { gte: daysAgo(7) },
      },
    }),
    prisma.user.count({
      where: {
        selfieStatus: "rejected",
        selfieLastCheckedAt: { gte: daysAgo(7) },
      },
    }),
    prisma.faceCheckAttempt.count({
      where: {
        status: "failed",
        createdAt: { gte: daysAgo(7) },
      },
    }),
    prisma.idAgeCheckSession.count({
      where: {
        completedAt: { gte: daysAgo(7) },
        ageVerified: false,
      },
    }),
  ]);
  const verificationFailures7d = recentRejectedSelfies + recentFaceCheckFailures + recentIdAgeFailures;

  const [trust, retention, concierge, matchTrend] = await Promise.all([
    Promise.resolve(getTrustFeatureStatuses(process.env)),
    getRetentionHealthSnapshot(),
    getConciergeMetrics(),
    getRecentMatchSystemKpiHistory({ limit: 7, ensureCoverage: true }),
  ]);

  const latestMatch = matchTrend[0] ?? null;
  const matchOps = buildMatchOpsAlerts(latestMatch);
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

  return {
    generatedAt: new Date().toISOString(),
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
    },
    waitlist: {
      total: waitlistTotal,
      last7d: waitlistLast7d,
    },
    invites: {
      created: invitesCreated,
      redeemed: invitesRedeemed,
      active: activeInvites,
    },
    members: {
      usersInScope,
      active: activeMembers,
      newToday: newMembersToday,
    },
    verificationFunnel: {
      intakeComplete,
      phoneVerified,
      selfieApproved,
      rcfaCompleted,
      matchable: activeMembers,
    },
    trust,
    moderation: {
      openCases: openModerationCases,
      urgentCases: urgentModerationCases,
      casesLast7d: moderationCasesLast7d,
      reportsLast7d,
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
    alerts,
  };
}
