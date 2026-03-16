import { Prisma } from "../prismaClient";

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

export type MatchSystemKpiDailySnapshot = MatchOperatingMetrics["system"] & {
  date: Date;
  computedAt: Date;
};

type ProjectedUserMatchBehaviorMetrics = UserMatchBehaviorMetrics & {
  computedAt: Date;
};

const PERSONAL_ACTIVITY_WINDOW_DAYS = 30;
const PERSONAL_OUTCOME_WINDOW_DAYS = 90;
const SYSTEM_WINDOW_DAYS = 28;
const DEFAULT_SYSTEM_HISTORY_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const USER_METRICS_STALE_MS = 6 * 60 * 60 * 1000;
const SYSTEM_METRICS_STALE_MS = 60 * 60 * 1000;
const missingProjectionWarnings = new Set<string>();

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * DAY_MS);
}

function daysAgoFrom(referenceDate: Date, days: number): Date {
  return new Date(referenceDate.getTime() - days * DAY_MS);
}

function startOfUtcDay(value: Date): Date {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

function endOfUtcDay(value: Date): Date {
  const start = startOfUtcDay(value);
  return new Date(start.getTime() + DAY_MS - 1);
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
    if (error.code === "P2010") {
      const meta = (error.meta ?? {}) as Record<string, unknown>;
      const code = String(meta.code ?? "").toLowerCase();
      const message = String(meta.message ?? "").toLowerCase();
      return code === "42p01" || message.includes(tableHint.toLowerCase());
    }
  }

  const message = error instanceof Error ? error.message.toLowerCase() : String(error ?? "").toLowerCase();
  return (
    message.includes(tableHint.toLowerCase()) &&
    (message.includes("does not exist") || message.includes("not found") || message.includes("relation"))
  );
}

function warnMissingProjection(tableName: string): void {
  if (missingProjectionWarnings.has(tableName)) {
    return;
  }
  missingProjectionWarnings.add(tableName);
  console.warn(`[match-operating-metrics] projection table unavailable: ${tableName}`);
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

async function safeExecuteProjection(params: {
  tableHint: string;
  run: () => Promise<unknown>;
}): Promise<void> {
  try {
    await params.run();
  } catch (error) {
    if (isMissingTableError(error, params.tableHint)) {
      warnMissingProjection(params.tableHint);
      return;
    }
    throw error;
  }
}

function isStale(computedAt: Date, staleMs: number): boolean {
  return Date.now() - computedAt.getTime() > staleMs;
}

function coerceNumber(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "bigint") {
    return Number(value);
  }
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return fallback;
}

function coerceDate(value: unknown): Date | null {
  if (value instanceof Date) {
    return value;
  }
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  return null;
}

function normalizeSystemSnapshot(
  row: Omit<MatchSystemKpiDailySnapshot, "successfulDatesPer100VerifiedActiveUsers"> & {
    successfulDatesPer100VerifiedActiveUsers: number | null;
  },
): MatchSystemKpiDailySnapshot {
  return {
    ...row,
    successfulDatesPer100VerifiedActiveUsers:
      row.successfulDatesPer100VerifiedActiveUsers == null
        ? null
        : Number(row.successfulDatesPer100VerifiedActiveUsers.toFixed(2)),
  };
}

async function computeUserMatchBehaviorMetricsLive(userIds: string[]): Promise<Map<string, UserMatchBehaviorMetrics>> {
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

async function computeSystemMetricsLive(asOf = new Date()): Promise<MatchOperatingMetrics["system"]> {
  const systemSince = daysAgoFrom(asOf, SYSTEM_WINDOW_DAYS);

  const [verifiedActiveRows, chatsOpened, firstMessageRows, successfulDates, positiveFeedbackCount, hardNoFeedbackCount] =
    await Promise.all([
      safeFindMany({
        tableHint: "user_activity_days",
        run: () =>
          prisma.userActivityDay.findMany({
            where: {
              day: {
                gte: systemSince,
                lte: asOf,
              },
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
              chatOpenedAt: {
                gte: systemSince,
                lte: asOf,
              },
            },
          }),
      }),
      safeFindMany({
        tableHint: "match_messages",
        run: () =>
          prisma.matchMessage.findMany({
            where: {
              createdAt: {
                gte: systemSince,
                lte: asOf,
              },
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
                {
                  completedAt: {
                    gte: systemSince,
                    lte: asOf,
                  },
                },
                {
                  releasedAt: {
                    gte: systemSince,
                    lte: asOf,
                  },
                },
                {
                  updatedAt: {
                    gte: systemSince,
                    lte: asOf,
                  },
                },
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
              createdAt: {
                gte: systemSince,
                lte: asOf,
              },
            },
          }),
      }),
      safeCount({
        tableHint: "match_feedback",
        run: () =>
          prisma.matchFeedback.count({
            where: {
              action: "hard_no",
              createdAt: {
                gte: systemSince,
                lte: asOf,
              },
            },
          }),
      }),
    ]);

  const verifiedActiveUsers = verifiedActiveRows.length;
  const successfulDatesPer100VerifiedActiveUsers =
    verifiedActiveUsers > 0 ? Number(((successfulDates / verifiedActiveUsers) * 100).toFixed(2)) : null;

  return {
    windowDays: SYSTEM_WINDOW_DAYS,
    verifiedActiveUsers,
    chatsOpened,
    matchesWithFirstMessage: firstMessageRows.length,
    successfulDates,
    positiveFeedbackCount,
    hardNoFeedbackCount,
    successfulDatesPer100VerifiedActiveUsers,
  };
}

async function readProjectedUserMetrics(userIds: string[]): Promise<Map<string, ProjectedUserMatchBehaviorMetrics>> {
  const ids = uniqueUserIds(userIds);
  const projected = new Map<string, ProjectedUserMatchBehaviorMetrics>();
  if (!ids.length) {
    return projected;
  }

  const rows = await safeFindMany({
    tableHint: "user_match_metrics",
    run: () =>
      prisma.$queryRaw<
        Array<{
          userId: string;
          activeDays30: unknown;
          chatsOpened30: unknown;
          messagesSent30: unknown;
          successfulDates90: unknown;
          noShowOrFailedDates90: unknown;
          reportsAgainst90: unknown;
          outcomeScore: unknown;
          computedAt: unknown;
        }>
      >(Prisma.sql`
        SELECT
          user_id AS "userId",
          active_days_30 AS "activeDays30",
          chats_opened_30 AS "chatsOpened30",
          messages_sent_30 AS "messagesSent30",
          successful_dates_90 AS "successfulDates90",
          no_show_or_failed_dates_90 AS "noShowOrFailedDates90",
          reports_against_90 AS "reportsAgainst90",
          outcome_score AS "outcomeScore",
          computed_at AS "computedAt"
        FROM "user_match_metrics"
        WHERE user_id IN (${Prisma.join(ids.map((userId) => Prisma.sql`${userId}::uuid`))})
      `),
    fallback: [],
  });

  rows.forEach((row) => {
    const computedAt = coerceDate(row.computedAt);
    if (!computedAt) {
      return;
    }
    projected.set(row.userId, {
      userId: row.userId,
      activeDays30: Math.round(coerceNumber(row.activeDays30)),
      chatsOpened30: Math.round(coerceNumber(row.chatsOpened30)),
      messagesSent30: Math.round(coerceNumber(row.messagesSent30)),
      successfulDates90: Math.round(coerceNumber(row.successfulDates90)),
      noShowOrFailedDates90: Math.round(coerceNumber(row.noShowOrFailedDates90)),
      reportsAgainst90: Math.round(coerceNumber(row.reportsAgainst90)),
      outcomeScore: Math.round(coerceNumber(row.outcomeScore)),
      computedAt,
    });
  });

  return projected;
}

async function upsertProjectedUserMetrics(metrics: UserMatchBehaviorMetrics[]): Promise<void> {
  for (const metric of metrics) {
    await safeExecuteProjection({
      tableHint: "user_match_metrics",
      run: () =>
        prisma.$executeRaw(Prisma.sql`
          INSERT INTO "user_match_metrics" (
            user_id,
            active_days_30,
            chats_opened_30,
            messages_sent_30,
            successful_dates_90,
            no_show_or_failed_dates_90,
            reports_against_90,
            outcome_score,
            computed_at
          )
          VALUES (
            ${metric.userId}::uuid,
            ${metric.activeDays30},
            ${metric.chatsOpened30},
            ${metric.messagesSent30},
            ${metric.successfulDates90},
            ${metric.noShowOrFailedDates90},
            ${metric.reportsAgainst90},
            ${metric.outcomeScore},
            NOW()
          )
          ON CONFLICT (user_id) DO UPDATE SET
            active_days_30 = EXCLUDED.active_days_30,
            chats_opened_30 = EXCLUDED.chats_opened_30,
            messages_sent_30 = EXCLUDED.messages_sent_30,
            successful_dates_90 = EXCLUDED.successful_dates_90,
            no_show_or_failed_dates_90 = EXCLUDED.no_show_or_failed_dates_90,
            reports_against_90 = EXCLUDED.reports_against_90,
            outcome_score = EXCLUDED.outcome_score,
            computed_at = NOW()
        `),
    });
  }
}

async function readProjectedSystemKpiForDate(date: Date): Promise<MatchSystemKpiDailySnapshot | null> {
  const day = startOfUtcDay(date);
  const rows = await safeFindMany({
    tableHint: "match_system_kpi_daily",
    run: () =>
      prisma.$queryRaw<
        Array<{
          date: unknown;
          windowDays: unknown;
          verifiedActiveUsers: unknown;
          chatsOpened: unknown;
          matchesWithFirstMessage: unknown;
          successfulDates: unknown;
          positiveFeedbackCount: unknown;
          hardNoFeedbackCount: unknown;
          successfulDatesPer100VerifiedActiveUsers: unknown;
          computedAt: unknown;
        }>
      >(Prisma.sql`
        SELECT
          date AS "date",
          window_days AS "windowDays",
          verified_active_users AS "verifiedActiveUsers",
          chats_opened AS "chatsOpened",
          matches_with_first_message AS "matchesWithFirstMessage",
          successful_dates AS "successfulDates",
          positive_feedback_count AS "positiveFeedbackCount",
          hard_no_feedback_count AS "hardNoFeedbackCount",
          successful_dates_per_100_verified_active_users AS "successfulDatesPer100VerifiedActiveUsers",
          computed_at AS "computedAt"
        FROM "match_system_kpi_daily"
        WHERE date = ${day}::date
        LIMIT 1
      `),
    fallback: [],
  });

  const row = rows[0];
  if (!row) {
    return null;
  }

  const computedAt = coerceDate(row.computedAt);
  const snapshotDate = coerceDate(row.date);
  if (!computedAt || !snapshotDate) {
    return null;
  }

  return normalizeSystemSnapshot({
    date: snapshotDate,
    computedAt,
    windowDays: Math.round(coerceNumber(row.windowDays, SYSTEM_WINDOW_DAYS)),
    verifiedActiveUsers: Math.round(coerceNumber(row.verifiedActiveUsers)),
    chatsOpened: Math.round(coerceNumber(row.chatsOpened)),
    matchesWithFirstMessage: Math.round(coerceNumber(row.matchesWithFirstMessage)),
    successfulDates: Math.round(coerceNumber(row.successfulDates)),
    positiveFeedbackCount: Math.round(coerceNumber(row.positiveFeedbackCount)),
    hardNoFeedbackCount: Math.round(coerceNumber(row.hardNoFeedbackCount)),
    successfulDatesPer100VerifiedActiveUsers:
      row.successfulDatesPer100VerifiedActiveUsers == null
        ? null
        : coerceNumber(row.successfulDatesPer100VerifiedActiveUsers, 0),
  });
}

async function readRecentProjectedSystemKpis(limit: number): Promise<MatchSystemKpiDailySnapshot[]> {
  const normalizedLimit = Math.max(1, Math.min(limit, 31));
  const rows = await safeFindMany({
    tableHint: "match_system_kpi_daily",
    run: () =>
      prisma.$queryRaw<
        Array<{
          date: unknown;
          windowDays: unknown;
          verifiedActiveUsers: unknown;
          chatsOpened: unknown;
          matchesWithFirstMessage: unknown;
          successfulDates: unknown;
          positiveFeedbackCount: unknown;
          hardNoFeedbackCount: unknown;
          successfulDatesPer100VerifiedActiveUsers: unknown;
          computedAt: unknown;
        }>
      >(Prisma.sql`
        SELECT
          date AS "date",
          window_days AS "windowDays",
          verified_active_users AS "verifiedActiveUsers",
          chats_opened AS "chatsOpened",
          matches_with_first_message AS "matchesWithFirstMessage",
          successful_dates AS "successfulDates",
          positive_feedback_count AS "positiveFeedbackCount",
          hard_no_feedback_count AS "hardNoFeedbackCount",
          successful_dates_per_100_verified_active_users AS "successfulDatesPer100VerifiedActiveUsers",
          computed_at AS "computedAt"
        FROM "match_system_kpi_daily"
        ORDER BY date DESC
        LIMIT ${normalizedLimit}
      `),
    fallback: [],
  });

  return rows
    .map((row) => {
      const computedAt = coerceDate(row.computedAt);
      const snapshotDate = coerceDate(row.date);
      if (!computedAt || !snapshotDate) {
        return null;
      }

      return normalizeSystemSnapshot({
        date: snapshotDate,
        computedAt,
        windowDays: Math.round(coerceNumber(row.windowDays, SYSTEM_WINDOW_DAYS)),
        verifiedActiveUsers: Math.round(coerceNumber(row.verifiedActiveUsers)),
        chatsOpened: Math.round(coerceNumber(row.chatsOpened)),
        matchesWithFirstMessage: Math.round(coerceNumber(row.matchesWithFirstMessage)),
        successfulDates: Math.round(coerceNumber(row.successfulDates)),
        positiveFeedbackCount: Math.round(coerceNumber(row.positiveFeedbackCount)),
        hardNoFeedbackCount: Math.round(coerceNumber(row.hardNoFeedbackCount)),
        successfulDatesPer100VerifiedActiveUsers:
          row.successfulDatesPer100VerifiedActiveUsers == null
            ? null
            : coerceNumber(row.successfulDatesPer100VerifiedActiveUsers, 0),
      });
    })
    .filter((snapshot): snapshot is MatchSystemKpiDailySnapshot => Boolean(snapshot));
}

async function upsertProjectedSystemKpi(date: Date, metrics: MatchOperatingMetrics["system"]): Promise<void> {
  const day = startOfUtcDay(date);
  const sanitizedMetrics = {
    windowDays: coerceNumber(metrics.windowDays),
    verifiedActiveUsers: coerceNumber(metrics.verifiedActiveUsers),
    chatsOpened: coerceNumber(metrics.chatsOpened),
    matchesWithFirstMessage: coerceNumber(metrics.matchesWithFirstMessage),
    successfulDates: coerceNumber(metrics.successfulDates),
    positiveFeedbackCount: coerceNumber(metrics.positiveFeedbackCount),
    hardNoFeedbackCount: coerceNumber(metrics.hardNoFeedbackCount),
    successfulDatesPer100VerifiedActiveUsers:
      metrics.successfulDatesPer100VerifiedActiveUsers == null
        ? null
        : Number(metrics.successfulDatesPer100VerifiedActiveUsers),
  };
  await safeExecuteProjection({
    tableHint: "match_system_kpi_daily",
    run: () =>
      prisma.$executeRaw(Prisma.sql`
        INSERT INTO "match_system_kpi_daily" (
          date,
          window_days,
          verified_active_users,
          chats_opened,
          matches_with_first_message,
          successful_dates,
          positive_feedback_count,
          hard_no_feedback_count,
          successful_dates_per_100_verified_active_users,
          computed_at
        )
        VALUES (
          ${day}::date,
          ${sanitizedMetrics.windowDays},
          ${sanitizedMetrics.verifiedActiveUsers},
          ${sanitizedMetrics.chatsOpened},
          ${sanitizedMetrics.matchesWithFirstMessage},
          ${sanitizedMetrics.successfulDates},
          ${sanitizedMetrics.positiveFeedbackCount},
          ${sanitizedMetrics.hardNoFeedbackCount},
          ${sanitizedMetrics.successfulDatesPer100VerifiedActiveUsers},
          NOW()
        )
        ON CONFLICT (date) DO UPDATE SET
          window_days = EXCLUDED.window_days,
          verified_active_users = EXCLUDED.verified_active_users,
          chats_opened = EXCLUDED.chats_opened,
          matches_with_first_message = EXCLUDED.matches_with_first_message,
          successful_dates = EXCLUDED.successful_dates,
          positive_feedback_count = EXCLUDED.positive_feedback_count,
          hard_no_feedback_count = EXCLUDED.hard_no_feedback_count,
          successful_dates_per_100_verified_active_users = EXCLUDED.successful_dates_per_100_verified_active_users,
          computed_at = NOW()
      `),
  });
}

export async function refreshUserMatchBehaviorMetrics(userIds: string[]): Promise<Map<string, UserMatchBehaviorMetrics>> {
  const metrics = await computeUserMatchBehaviorMetricsLive(userIds);
  await upsertProjectedUserMetrics(Array.from(metrics.values()));
  return metrics;
}

export async function refreshMatchSystemKpiSnapshot(asOf = new Date()): Promise<MatchSystemKpiDailySnapshot> {
  const metrics = await computeSystemMetricsLive(asOf);
  await upsertProjectedSystemKpi(asOf, metrics);
  return {
    ...metrics,
    date: startOfUtcDay(asOf),
    computedAt: new Date(),
  };
}

export async function refreshRecentMatchSystemKpis(days = DEFAULT_SYSTEM_HISTORY_DAYS): Promise<MatchSystemKpiDailySnapshot[]> {
  const normalizedDays = Math.max(1, Math.min(days, 31));
  const now = new Date();
  const refreshed: MatchSystemKpiDailySnapshot[] = [];
  for (let offset = normalizedDays - 1; offset >= 0; offset -= 1) {
    const targetDay = new Date(now.getTime() - offset * DAY_MS);
    const asOf = offset === 0 ? now : endOfUtcDay(targetDay);
    refreshed.push(await refreshMatchSystemKpiSnapshot(asOf));
  }

  const projected = await readRecentProjectedSystemKpis(normalizedDays);
  return projected.length
    ? projected
    : refreshed.sort((left, right) => right.date.getTime() - left.date.getTime());
}

export async function getRecentMatchSystemKpiHistory(options?: {
  limit?: number;
  ensureCoverage?: boolean;
}): Promise<MatchSystemKpiDailySnapshot[]> {
  const limit = Math.max(1, Math.min(options?.limit ?? DEFAULT_SYSTEM_HISTORY_DAYS, 31));
  let snapshots = await readRecentProjectedSystemKpis(limit);
  const needsCoverage = options?.ensureCoverage === true && snapshots.length < limit;
  const latestIsStale = snapshots[0] ? isStale(snapshots[0].computedAt, SYSTEM_METRICS_STALE_MS) : true;
  if (needsCoverage || latestIsStale) {
    snapshots = await refreshRecentMatchSystemKpis(limit);
  }
  return snapshots.slice(0, limit);
}

export async function refreshProjectedMatchMetrics(params: {
  userIds?: string[];
  refreshSystem?: boolean;
}): Promise<void> {
  const userIds = uniqueUserIds(params.userIds ?? []);
  const tasks: Array<Promise<unknown>> = [];
  if (userIds.length) {
    tasks.push(refreshUserMatchBehaviorMetrics(userIds));
  }
  if (params.refreshSystem !== false) {
    tasks.push(refreshMatchSystemKpiSnapshot());
  }
  await Promise.all(tasks);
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

  const projected = await readProjectedUserMetrics(ids);
  const staleOrMissingIds: string[] = [];

  ids.forEach((userId) => {
    const snapshot = projected.get(userId);
    if (!snapshot || isStale(snapshot.computedAt, USER_METRICS_STALE_MS)) {
      staleOrMissingIds.push(userId);
      return;
    }

    metrics.set(userId, {
      userId: snapshot.userId,
      activeDays30: snapshot.activeDays30,
      chatsOpened30: snapshot.chatsOpened30,
      messagesSent30: snapshot.messagesSent30,
      successfulDates90: snapshot.successfulDates90,
      noShowOrFailedDates90: snapshot.noShowOrFailedDates90,
      reportsAgainst90: snapshot.reportsAgainst90,
      outcomeScore: snapshot.outcomeScore,
    });
  });

  if (staleOrMissingIds.length) {
    const refreshed = await refreshUserMatchBehaviorMetrics(staleOrMissingIds);
    refreshed.forEach((metric, userId) => {
      metrics.set(userId, metric);
    });
  }

  return metrics;
}

async function getSystemMetricsSnapshot(): Promise<MatchOperatingMetrics["system"]> {
  const projected = await readProjectedSystemKpiForDate(new Date());
  if (projected && !isStale(projected.computedAt, SYSTEM_METRICS_STALE_MS)) {
    return {
      windowDays: projected.windowDays,
      verifiedActiveUsers: projected.verifiedActiveUsers,
      chatsOpened: projected.chatsOpened,
      matchesWithFirstMessage: projected.matchesWithFirstMessage,
      successfulDates: projected.successfulDates,
      positiveFeedbackCount: projected.positiveFeedbackCount,
      hardNoFeedbackCount: projected.hardNoFeedbackCount,
      successfulDatesPer100VerifiedActiveUsers: projected.successfulDatesPer100VerifiedActiveUsers,
    };
  }

  const refreshed = await refreshMatchSystemKpiSnapshot();
  return {
    windowDays: refreshed.windowDays,
    verifiedActiveUsers: refreshed.verifiedActiveUsers,
    chatsOpened: refreshed.chatsOpened,
    matchesWithFirstMessage: refreshed.matchesWithFirstMessage,
    successfulDates: refreshed.successfulDates,
    positiveFeedbackCount: refreshed.positiveFeedbackCount,
    hardNoFeedbackCount: refreshed.hardNoFeedbackCount,
    successfulDatesPer100VerifiedActiveUsers: refreshed.successfulDatesPer100VerifiedActiveUsers,
  };
}

export async function buildMatchOperatingMetricsForUser(userId: string): Promise<MatchOperatingMetrics> {
  const [personalMetricsMap, system] = await Promise.all([
    getUserMatchBehaviorMetrics([userId]),
    getSystemMetricsSnapshot(),
  ]);

  return {
    personal: personalMetricsMap.get(userId) ?? zeroMetrics(userId),
    system,
  };
}
