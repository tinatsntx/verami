import crypto from "crypto";
import { Prisma, type PilotKpiDaily, type RegionLaunchConfig } from "../prismaClient";

import { prisma } from "../db/prisma";
import { launchGateConfig } from "../config/launchGate";

export type PilotKpiMetrics = {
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
      createdAt: {
        gte: dayStart,
        lt: dayEnd,
      },
    },
  });

  const verifiedWAUInPilot = await prisma.user.count({
    where: {
      launchMode: "IN_PILOT",
      phoneVerified: true,
      selfieStatus: "approved",
      OR: [
        { verificationRefreshedAt: { gte: wauStart } },
        { verifiedAt: { gte: wauStart } },
        { createdAt: { gte: wauStart } },
      ],
    },
  });

  const reportsInWindow = await prisma.report.count({
    where: {
      createdAt: {
        gte: wauStart,
        lt: dayEnd,
      },
    },
  });

  const reportsPer100WAU =
    verifiedWAUInPilot > 0 ? Number(((reportsInWindow / verifiedWAUInPilot) * 100).toFixed(2)) : null;

  const metrics: PilotKpiMetrics = {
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
  for (const record of sorted) {
    const metrics = record.metrics as PilotKpiMetrics;
    const passesWau = metrics.verifiedWAUInPilot >= criteria.verifiedWauThreshold;
    const passesReports =
      metrics.reportsPer100WAU == null || metrics.reportsPer100WAU <= criteria.maxReportsPer100Wau;
    if (passesWau && passesReports) {
      consecutiveDays += 1;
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
  actor = "system",
): Promise<{ promoted: boolean; eligibility: { eligibleForPublic: boolean; consecutiveDays: number } }> {
  const eligibility = evaluatePromotionEligibility(region, records);
  if (!region.autoPromoteEnabled || region.mode === "PUBLIC" || !eligibility.eligibleForPublic) {
    return { promoted: false, eligibility };
  }

  const updated = await prisma.regionLaunchConfig.update({
    where: { regionKey: region.regionKey },
    data: { mode: "PUBLIC", updatedByAdminId: actor },
  });

  await prisma.adminAudit.create({
    data: {
      actor,
      action: "launch.promote",
      entityType: "region_launch_config",
      entityId: region.regionKey,
      before: region as Prisma.InputJsonValue,
      after: updated as Prisma.InputJsonValue,
      notes: "auto_promote",
    },
  });

  return { promoted: true, eligibility };
}
