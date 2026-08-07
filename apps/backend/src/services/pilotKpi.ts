import crypto from "crypto";
import { type PilotKpiDaily, type RegionLaunchConfig } from "../prismaClient";

import { prisma } from "../db/prisma";
import { launchGateConfig } from "../config/launchGate";

export type PilotKpiMetrics = {
  metricScopeVersion: typeof PILOT_KPI_SCOPE_VERSION;
  regionKey: string;
  activityWindowDays: 7;
  totalSignupsInPilot: number;
  verifiedWAUInPilot: number;
  reportsPer100WAU: number | null;
  medianViableProfilesCount: number | null;
};

type PromoteCriteria = {
  verifiedWauThreshold: number;
  maxReportsPer100Wau: number;
  minConsecutiveDays: number;
};

const DAY_MS = 24 * 60 * 60 * 1000;
export const PILOT_KPI_SCOPE_VERSION = "region_activity_v1" as const;

const startOfDayUtc = (value: Date): Date => {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
};

const addDays = (value: Date, days: number): Date => {
  return new Date(value.getTime() + days * DAY_MS);
};

const coerceNumber = (value: unknown, fallback: number): number => {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
};

const readCriteria = (region: RegionLaunchConfig): PromoteCriteria => {
  const defaults: PromoteCriteria = {
    verifiedWauThreshold: launchGateConfig.promoteVerifiedWauThreshold,
    maxReportsPer100Wau: launchGateConfig.promoteMaxReportsPer100Wau,
    minConsecutiveDays: launchGateConfig.promoteMinConsecutiveDays,
  };
  const raw = region.promoteCriteriaJson;
  if (!raw || typeof raw !== "object") {
    return defaults;
  }
  const criteria = raw as Record<string, unknown>;
  return {
    verifiedWauThreshold: coerceNumber(criteria.verifiedWauThreshold, defaults.verifiedWauThreshold),
    maxReportsPer100Wau: coerceNumber(criteria.maxReportsPer100Wau, defaults.maxReportsPer100Wau),
    minConsecutiveDays: coerceNumber(criteria.minConsecutiveDays, defaults.minConsecutiveDays),
  };
};

export async function computePilotKpiDaily(
  region: RegionLaunchConfig,
  date: Date,
): Promise<{ record: PilotKpiDaily; metrics: PilotKpiMetrics }> {
  const dayStart = startOfDayUtc(date);
  const dayEnd = addDays(dayStart, 1);
  const wauStart = addDays(dayStart, -6);

  const totalSignupsInPilot = await prisma.user.count({
    where: {
      launchMode: "IN_PILOT",
      launchRegionKey: region.regionKey,
      createdAt: {
        gte: dayStart,
        lt: dayEnd,
      },
    },
  });

  const verifiedWAUInPilot = await prisma.user.count({
    where: {
      launchMode: "IN_PILOT",
      launchRegionKey: region.regionKey,
      phoneVerified: true,
      selfieStatus: "approved",
      activityDays: {
        some: {
          day: {
            gte: wauStart,
            lt: dayEnd,
          },
        },
      },
    },
  });

  const reportsInWindow = await prisma.report.count({
    where: {
      createdAt: {
        gte: wauStart,
        lt: dayEnd,
      },
      OR: [
        { reporterUser: { is: { launchRegionKey: region.regionKey } } },
        { reportedUser: { is: { launchRegionKey: region.regionKey } } },
      ],
    },
  });

  const reportsPer100WAU =
    verifiedWAUInPilot > 0 ? Number(((reportsInWindow / verifiedWAUInPilot) * 100).toFixed(2)) : null;

  const metrics: PilotKpiMetrics = {
    metricScopeVersion: PILOT_KPI_SCOPE_VERSION,
    regionKey: region.regionKey,
    activityWindowDays: 7,
    totalSignupsInPilot,
    verifiedWAUInPilot,
    reportsPer100WAU,
    medianViableProfilesCount: null,
  };

  const record = await prisma.pilotKpiDaily.upsert({
    where: {
      date_regionKey: {
        date: dayStart,
        regionKey: region.regionKey,
      },
    },
    create: {
      id: crypto.randomUUID(),
      date: dayStart,
      regionKey: region.regionKey,
      metrics,
    },
    update: {
      metrics,
    },
  });

  return { record, metrics };
}

export async function refreshPilotKpis(
  region: RegionLaunchConfig,
  days = 7,
): Promise<{ records: PilotKpiDaily[]; metricsByDay: PilotKpiMetrics[] }> {
  const today = startOfDayUtc(new Date());
  const records: PilotKpiDaily[] = [];
  const metricsByDay: PilotKpiMetrics[] = [];

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const target = addDays(today, -offset);
    const { record, metrics } = await computePilotKpiDaily(region, target);
    records.push(record);
    metricsByDay.push(metrics);
  }

  return { records, metricsByDay };
}

export function evaluatePromotionEligibility(
  region: RegionLaunchConfig,
  records: PilotKpiDaily[],
): { eligibleForPublic: boolean; consecutiveDays: number; criteria: PromoteCriteria } {
  const criteria = readCriteria(region);
  const sorted = [...records].sort((a, b) => b.date.getTime() - a.date.getTime());

  let consecutiveDays = 0;
  let expectedDate: Date | null = null;
  for (const record of sorted) {
    const metrics = record.metrics as unknown as Partial<PilotKpiMetrics>;
    const recordDay = startOfDayUtc(record.date);
    const isConsecutiveDate = expectedDate === null || recordDay.getTime() === expectedDate.getTime();
    const hasCurrentRegionalScope =
      record.regionKey === region.regionKey &&
      metrics.metricScopeVersion === PILOT_KPI_SCOPE_VERSION &&
      metrics.regionKey === region.regionKey &&
      metrics.activityWindowDays === 7;
    const passesWau =
      typeof metrics.verifiedWAUInPilot === "number" &&
      metrics.verifiedWAUInPilot >= criteria.verifiedWauThreshold;
    const passesReports =
      metrics.reportsPer100WAU == null ||
      (typeof metrics.reportsPer100WAU === "number" &&
        metrics.reportsPer100WAU <= criteria.maxReportsPer100Wau);
    if (isConsecutiveDate && hasCurrentRegionalScope && passesWau && passesReports) {
      consecutiveDays += 1;
      expectedDate = addDays(recordDay, -1);
      continue;
    }
    break;
  }

  return {
    eligibleForPublic: consecutiveDays >= criteria.minConsecutiveDays,
    consecutiveDays,
    criteria,
  };
}

export async function maybeAutoPromoteRegion(
  region: RegionLaunchConfig,
  records: PilotKpiDaily[],
  _actor = "system",
): Promise<{
  promoted: boolean;
  eligibility: { eligibleForPublic: boolean; consecutiveDays: number };
  blockedReason?: "manual_activation_required";
}> {
  const eligibility = evaluatePromotionEligibility(region, records);
  if (!region.autoPromoteEnabled || region.mode === "PUBLIC" || !eligibility.eligibleForPublic) {
    return { promoted: false, eligibility };
  }

  // Opening a region to the public is an owner-gated release action. KPI jobs
  // may recommend promotion, but must never mutate launch mode automatically.
  // Operators can use the authenticated launch controls after reviewing the
  // release evidence and explicit approval.
  return {
    promoted: false,
    eligibility,
    blockedReason: "manual_activation_required",
  };
}
