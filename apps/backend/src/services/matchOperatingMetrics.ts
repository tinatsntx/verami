import { Prisma } from "@prisma/client";

import { prisma } from "../db/prisma";
import { computeRelationshipOutcomeScore, type RelationshipBehaviorSignals } from "./relationshipProfile";

export type UserMatchBehaviorMetrics = RelationshipBehaviorSignals & {
  userId: string;
  outcomeScore: number;
};

export type MatchOperatingMetrics = {
  personal: UserMatchBehaviorMetrics;
  system: {
    windowDays: number;
    verifiedActiveUsers: number;
    chatsOpened: number;
    matchesWithFirstMessage: number;
    successfulDates: number;
    positiveFeedbackCount: number;
    hardNoFeedbackCount: number;
    successfulDatesPer100VerifiedActiveUsers: number | null;
  };
};

const PERSONAL_ACTIVITY_WINDOW_DAYS = 30;
const PERSONAL_OUTCOME_WINDOW_DAYS = 90;
const SYSTEM_WINDOW_DAYS = 28;
const DAY_MS = 24 * 60 * 60 * 1000;

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * DAY_MS);
}

function uniqueUserIds(userIds: string[]): string[] {
  return Array.from(new Set(userIds.filter((value) => value.trim().length > 0)));
}

function zeroMetrics(userId: string): UserMatchBehaviorMetrics {
  const base: RelationshipBehaviorSignals = {
    activeDays30: 0,
    chatsOpened30: 0,
    messagesSent30: 0,
    successfulDates90: 0,
    noShowOrFailedDates90: 0,
    reportsAgainst90: 0,
  };

  return {
    userId,
    ...base,
    outcomeScore: computeRelationshipOutcomeScore(base),
  };
}

function isMissingTableError(error: unknown, tableHint: string): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2021") {
      const table = String(error.meta?.table ?? "").toLowerCase();
      return !table || table.includes(tableHint.toLowerCase());
    }
  }
  return false;
}

async function safeFindMany<T>(params: {
  tableHint: string;
  run: () => Promise<T>;
  fallback: T;
}): Promise<T> {
  try {
    return await params.run();
  } catch (error) {
    if (isMissingTableError(error, params.tableHint)) {
      return params.fallback;
    }
    throw error;
  }
}

async function safeCount(params: {
  tableHint: string;
  run: () => Promise<number>;
}): Promise<number> {
  return safeFindMany({
    tableHint: params.tableHint,
    run: params.run,
    fallback: 0,
  });
}

export async function getUserMatchBehaviorMetrics(userIds: string[]): Promise<Map<string, UserMatchBehaviorMetrics>> {
  const ids = uniqueUserIds(userIds);
  const metrics = new Map<string, UserMatchBehaviorMetrics>();
  ids.forEach((userId) => {
    metrics.set(userId, zeroMetrics(userId));
  });

  if (!ids.length) {
    return metrics;
  }

  const since30 = daysAgo(PERSONAL_ACTIVITY_WINDOW_DAYS);
  const since90 = daysAgo(PERSONAL_OUTCOME_WINDOW_DAYS);

  const [activityRows, messageRows, reportRows] = await Promise.all([
    safeFindMany({
      tableHint: "user_activity_days",
      run: () =>
        prisma.userActivityDay.findMany({
          where: {
            userId: { in: ids },
            day: { gte: since30 },
          },
          select: { userId: true },
        }),
      fallback: [] as Array<{ userId: string }>,
    }),
    safeFindMany({
      tableHint: "match_messages",
      run: () =>
        prisma.matchMessage.findMany({
          where: {
            senderId: { in: ids },
            createdAt: { gte: since30 },
          },
          select: { senderId: true },
        }),
      fallback: [] as Array<{ senderId: string }>,
    }),
    safeFindMany({
      tableHint: "reports",
      run: () =>
        prisma.report.findMany({
          where: {
            reported: { in: ids },
            createdAt: { gte: since90 },
          },
          select: { reported: true },
        }),
      fallback: [] as Array<{ reported: string | null }>,
    }),
  ]);

  const [chatRows, stakeRows] = await Promise.all([
    prisma.match.findMany({
      where: {
        OR: [{ a: { in: ids } }, { b: { in: ids } }],
        chatOpenedAt: { gte: since30 },
      },
      select: {
        a: true,
        b: true,
      },
    }),
    safeFindMany({
      tableHint: "date_stakes",
      run: () =>
        prisma.dateStake.findMany({
          where: {
            OR: [{ initiatorId: { in: ids } }, { counterpartId: { in: ids } }],
            updatedAt: { gte: since90 },
          },
          select: {
            initiatorId: true,
            counterpartId: true,
            status: true,
            ruleOutcome: true,
          },
        }),
      fallback: [],
    }),
  ]);

  activityRows.forEach((row) => {
    const metric = metrics.get(row.userId);
    if (metric) {
      metric.activeDays30 += 1;
    }
  });

  messageRows.forEach((row) => {
    const metric = metrics.get(row.senderId);
    if (metric) {
      metric.messagesSent30 += 1;
    }
  });

  reportRows.forEach((row) => {
    if (!row.reported) return;
    const metric = metrics.get(row.reported);
    if (metric) {
      metric.reportsAgainst90 += 1;
    }
  });

  chatRows.forEach((row) => {
    [row.a, row.b].forEach((participantId) => {
      if (!participantId) return;
      const metric = metrics.get(participantId);
      if (metric) {
        metric.chatsOpened30 += 1;
      }
    });
  });

  stakeRows.forEach((row) => {
    const participants = [row.initiatorId, row.counterpartId];
    const successful = row.status === "released_both" || row.ruleOutcome === "both_show";
    const failed =
      row.status === "released_one" ||
      row.status === "failed" ||
      row.ruleOutcome === "one_show" ||
      row.ruleOutcome === "grace_cancel";
    participants.forEach((participantId) => {
      const metric = metrics.get(participantId);
      if (!metric) return;
      if (successful) {
        metric.successfulDates90 += 1;
      } else if (failed) {
        metric.noShowOrFailedDates90 += 1;
      }
    });
  });

  metrics.forEach((metric) => {
    metric.outcomeScore = computeRelationshipOutcomeScore(metric);
  });

  return metrics;
}

export async function buildMatchOperatingMetricsForUser(userId: string): Promise<MatchOperatingMetrics> {
  const systemSince = daysAgo(SYSTEM_WINDOW_DAYS);

  const [personalMetricsMap, verifiedActiveRows, chatsOpened, firstMessageRows, successfulDates, positiveFeedbackCount, hardNoFeedbackCount] =
    await Promise.all([
      getUserMatchBehaviorMetrics([userId]),
      safeFindMany({
        tableHint: "user_activity_days",
        run: () =>
          prisma.userActivityDay.findMany({
            where: {
              day: { gte: systemSince },
              user: {
                is: {
                  phoneVerified: true,
                  selfieStatus: "approved",
                },
              },
            },
            select: { userId: true },
            distinct: ["userId"],
          }),
        fallback: [],
      }),
      safeCount({
        tableHint: "matches",
        run: () =>
          prisma.match.count({
            where: {
              chatOpenedAt: { gte: systemSince },
            },
          }),
      }),
      safeFindMany({
        tableHint: "match_messages",
        run: () =>
          prisma.matchMessage.findMany({
            where: {
              createdAt: { gte: systemSince },
            },
            select: { matchId: true },
            distinct: ["matchId"],
          }),
        fallback: [],
      }),
      safeCount({
        tableHint: "date_stakes",
        run: () =>
          prisma.dateStake.count({
            where: {
              status: "released_both",
              OR: [
                { completedAt: { gte: systemSince } },
                { releasedAt: { gte: systemSince } },
                { updatedAt: { gte: systemSince } },
              ],
            },
          }),
      }),
      safeCount({
        tableHint: "match_feedback",
        run: () =>
          prisma.matchFeedback.count({
            where: {
              action: "more_like_this",
              createdAt: { gte: systemSince },
            },
          }),
      }),
      safeCount({
        tableHint: "match_feedback",
        run: () =>
          prisma.matchFeedback.count({
            where: {
              action: "hard_no",
              createdAt: { gte: systemSince },
            },
          }),
      }),
    ]);

  const personal = personalMetricsMap.get(userId) ?? zeroMetrics(userId);
  const verifiedActiveUsers = verifiedActiveRows.length;
  const successfulDatesPer100VerifiedActiveUsers =
    verifiedActiveUsers > 0 ? Number(((successfulDates / verifiedActiveUsers) * 100).toFixed(2)) : null;

  return {
    personal,
    system: {
      windowDays: SYSTEM_WINDOW_DAYS,
      verifiedActiveUsers,
      chatsOpened,
      matchesWithFirstMessage: firstMessageRows.length,
      successfulDates,
      positiveFeedbackCount,
      hardNoFeedbackCount,
      successfulDatesPer100VerifiedActiveUsers,
    },
  };
}
