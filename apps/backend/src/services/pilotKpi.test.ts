import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMocks = vi.hoisted(() => ({
  userCount: vi.fn(),
  reportCount: vi.fn(),
  pilotKpiUpsert: vi.fn(),
  regionUpdate: vi.fn(),
  auditCreate: vi.fn(),
}));

vi.mock("../db/prisma", () => ({
  prisma: {
    user: { count: prismaMocks.userCount },
    report: { count: prismaMocks.reportCount },
    pilotKpiDaily: { upsert: prismaMocks.pilotKpiUpsert },
    regionLaunchConfig: { update: prismaMocks.regionUpdate },
    adminAudit: { create: prismaMocks.auditCreate },
  },
}));

import {
  PILOT_KPI_SCOPE_VERSION,
  computePilotKpiDaily,
  evaluatePromotionEligibility,
  maybeAutoPromoteRegion,
} from "./pilotKpi";

const region = {
  regionKey: "dfw",
  mode: "INVITE_ONLY",
  autoPromoteEnabled: true,
  promoteCriteriaJson: {
    verifiedWauThreshold: 2,
    maxReportsPer100Wau: 5,
    minConsecutiveDays: 3,
  },
} as any;

const scopedMetrics = (overrides: Record<string, unknown> = {}) => ({
  metricScopeVersion: PILOT_KPI_SCOPE_VERSION,
  regionKey: "dfw",
  activityWindowDays: 7,
  totalSignupsInPilot: 1,
  verifiedWAUInPilot: 3,
  reportsPer100WAU: 1,
  medianViableProfilesCount: null,
  ...overrides,
});

const recordFor = (
  date: string,
  metrics: Record<string, unknown> = scopedMetrics(),
  regionKey = "dfw",
) =>
  ({
    id: `kpi-${date}`,
    date: new Date(`${date}T00:00:00.000Z`),
    regionKey,
    metrics,
    createdAt: new Date(`${date}T01:00:00.000Z`),
  }) as any;

describe("pilot KPI regional activity scope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("counts only region-scoped signups, active verified members, and reports", async () => {
    prismaMocks.userCount.mockResolvedValueOnce(4).mockResolvedValueOnce(3);
    prismaMocks.reportCount.mockResolvedValue(1);
    prismaMocks.pilotKpiUpsert.mockImplementation(async ({ create }: any) => ({
      ...create,
      createdAt: new Date("2026-08-07T01:00:00.000Z"),
    }));

    const result = await computePilotKpiDaily(region, new Date("2026-08-07T12:00:00.000Z"));

    expect(prismaMocks.userCount).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: expect.objectContaining({
          launchMode: "IN_PILOT",
          launchRegionKey: "dfw",
        }),
      }),
    );
    expect(prismaMocks.userCount).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: expect.objectContaining({
          launchMode: "IN_PILOT",
          launchRegionKey: "dfw",
          phoneVerified: true,
          selfieStatus: "approved",
          activityDays: {
            some: {
              day: {
                gte: new Date("2026-08-01T00:00:00.000Z"),
                lt: new Date("2026-08-08T00:00:00.000Z"),
              },
            },
          },
        }),
      }),
    );
    expect(prismaMocks.reportCount).toHaveBeenCalledWith({
      where: {
        createdAt: {
          gte: new Date("2026-08-01T00:00:00.000Z"),
          lt: new Date("2026-08-08T00:00:00.000Z"),
        },
        OR: [
          { reporterUser: { is: { launchRegionKey: "dfw" } } },
          { reportedUser: { is: { launchRegionKey: "dfw" } } },
        ],
      },
    });
    expect(result.metrics).toEqual({
      metricScopeVersion: PILOT_KPI_SCOPE_VERSION,
      regionKey: "dfw",
      activityWindowDays: 7,
      totalSignupsInPilot: 4,
      verifiedWAUInPilot: 3,
      reportsPer100WAU: 33.33,
      medianViableProfilesCount: null,
    });
  });

  it("rejects legacy, cross-region, and non-consecutive records for promotion", () => {
    const legacy = recordFor("2026-08-07", {
      verifiedWAUInPilot: 400,
      reportsPer100WAU: 0,
    });
    const crossRegion = recordFor("2026-08-06", scopedMetrics(), "austin");
    const gap = recordFor("2026-08-04");

    expect(evaluatePromotionEligibility(region, [legacy, crossRegion, gap])).toMatchObject({
      eligibleForPublic: false,
      consecutiveDays: 0,
    });
  });

  it("recognizes only a consecutive run of current region-scoped activity records", () => {
    const records = [
      recordFor("2026-08-07"),
      recordFor("2026-08-06"),
      recordFor("2026-08-05"),
    ];

    expect(evaluatePromotionEligibility(region, records)).toMatchObject({
      eligibleForPublic: true,
      consecutiveDays: 3,
    });
  });

  it("never opens public access from a background KPI job", async () => {
    const records = [
      recordFor("2026-08-07"),
      recordFor("2026-08-06"),
      recordFor("2026-08-05"),
    ];

    await expect(maybeAutoPromoteRegion(region, records)).resolves.toMatchObject({
      promoted: false,
      blockedReason: "manual_activation_required",
      eligibility: { eligibleForPublic: true, consecutiveDays: 3 },
    });
    expect(prismaMocks.regionUpdate).not.toHaveBeenCalled();
    expect(prismaMocks.auditCreate).not.toHaveBeenCalled();
  });
});
