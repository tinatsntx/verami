import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  adminAuditCreateMock,
  buildLaunchGateConfigForRegionMock,
  evaluatePromotionEligibilityMock,
  getRegionLaunchConfigMock,
  listRegionLaunchConfigsMock,
  prismaRegionFindUniqueMock,
  prismaRegionUpdateMock,
  prismaRegionUpsertMock,
  refreshPilotKpisMock,
  sanitizePilotCitiesMock,
  sanitizeZipPrefixesMock,
} = vi.hoisted(() => ({
  adminAuditCreateMock: vi.fn(),
  buildLaunchGateConfigForRegionMock: vi.fn(),
  evaluatePromotionEligibilityMock: vi.fn(),
  getRegionLaunchConfigMock: vi.fn(),
  listRegionLaunchConfigsMock: vi.fn(),
  prismaRegionFindUniqueMock: vi.fn(),
  prismaRegionUpdateMock: vi.fn(),
  prismaRegionUpsertMock: vi.fn(),
  refreshPilotKpisMock: vi.fn(),
  sanitizePilotCitiesMock: vi.fn(),
  sanitizeZipPrefixesMock: vi.fn(),
}));

vi.mock("../middleware/adminAuth", () => ({
  requireAdmin: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as any).adminUser = "admin-test";
    next();
  },
}));
vi.mock("../db/prisma", () => ({
  prisma: {
    adminAudit: { create: adminAuditCreateMock },
    regionLaunchConfig: {
      findUnique: prismaRegionFindUniqueMock,
      update: prismaRegionUpdateMock,
      upsert: prismaRegionUpsertMock,
    },
  },
}));
vi.mock("../services/launchConfig", () => ({
  buildLaunchGateConfigForRegion: buildLaunchGateConfigForRegionMock,
  getRegionLaunchConfig: getRegionLaunchConfigMock,
  listRegionLaunchConfigs: listRegionLaunchConfigsMock,
  sanitizePilotCities: sanitizePilotCitiesMock,
  sanitizeZipPrefixes: sanitizeZipPrefixesMock,
}));
vi.mock("../services/pilotKpi", () => ({
  evaluatePromotionEligibility: evaluatePromotionEligibilityMock,
  refreshPilotKpis: refreshPilotKpisMock,
}));

import { adminRouter } from "./admin";

const app = express();
app.use(express.json());
app.use("/api/admin", adminRouter);

const texasRegion = {
  regionKey: "texas",
  name: "Dallas-Fort Worth",
  centerLat: 32.8,
  centerLng: -96.8,
  radiusMiles: 40,
  mode: "WAITLIST_ONLY",
  regionEnabled: false,
  admitsPaused: true,
  invitesPaused: true,
  newMemberDailyCap: 2,
  activeMemberCap: 10,
  fallbackMessage: "Pilot paused",
  autoPromoteEnabled: false,
  promoteCriteriaJson: null,
  zipPrefixesJson: ["750"],
  pilotCitiesJson: ["dallas"],
  updatedAt: new Date("2026-08-26T00:00:00.000Z"),
  updatedByAdminId: "old-admin",
} as const;

describe("admin launch-control routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listRegionLaunchConfigsMock.mockResolvedValue([texasRegion]);
    getRegionLaunchConfigMock.mockResolvedValue(texasRegion);
    sanitizePilotCitiesMock.mockImplementation((values: unknown) => values);
    sanitizeZipPrefixesMock.mockImplementation((values: unknown) => values);
    buildLaunchGateConfigForRegionMock.mockImplementation((region: typeof texasRegion) => ({
      pilotCities: region.pilotCitiesJson ?? [],
      zipPrefixesInPilot: region.zipPrefixesJson ?? [],
    }));
    prismaRegionFindUniqueMock.mockResolvedValue(texasRegion);
    prismaRegionUpsertMock.mockResolvedValue({ ...texasRegion, mode: "PUBLIC" });
    prismaRegionUpdateMock.mockResolvedValue({ ...texasRegion, mode: "PUBLIC" });
    adminAuditCreateMock.mockResolvedValue({});
    refreshPilotKpisMock.mockResolvedValue({ records: [] });
    evaluatePromotionEligibilityMock.mockReturnValue({ eligibleForPublic: true, consecutiveDays: 0, criteria: {} });
  });

  it("normalizes the Texas region on the list read surface", async () => {
    const response = await request(app).get("/api/admin/pilot/regions").expect(200);

    expect(response.body.items).toEqual([
      expect.objectContaining({
        regionKey: "texas",
        name: "Texas",
        mode: "PUBLIC",
        regionEnabled: true,
        admitsPaused: false,
        invitesPaused: false,
        newMemberDailyCap: null,
        activeMemberCap: null,
        fallbackMessage: null,
      }),
    ]);
  });

  it("rejects an attempt to change Texas to a gated launch mode", async () => {
    const response = await request(app)
      .post("/api/admin/pilot/texas/mode")
      .send({ mode: "WAITLIST_ONLY" })
      .expect(409);

    expect(response.body).toMatchObject({
      error: "TEXAS_PUBLIC_BETA_CONTROLS_LOCKED",
      regionKey: "texas",
    });
    expect(prismaRegionUpdateMock).not.toHaveBeenCalled();
  });

  it("forces safe controls when the Texas region definition is saved", async () => {
    const response = await request(app)
      .post("/api/admin/pilot/regions")
      .send({
        regionKey: "dfw",
        name: "Dallas-Fort Worth",
        centerLat: 32.8,
        centerLng: -96.8,
        radiusMiles: 40,
        mode: "PUBLIC",
        pilotCities: ["dallas"],
        zipPrefixes: ["750"],
      })
      .expect(200);

    expect(prismaRegionUpsertMock).toHaveBeenCalledWith({
      where: { regionKey: "texas" },
      create: expect.objectContaining({
        regionKey: "texas",
        name: "Texas",
        mode: "PUBLIC",
        regionEnabled: true,
        admitsPaused: false,
        invitesPaused: false,
        newMemberDailyCap: null,
        activeMemberCap: null,
        fallbackMessage: null,
      }),
      update: expect.objectContaining({
        mode: "PUBLIC",
        regionEnabled: true,
        admitsPaused: false,
        invitesPaused: false,
        newMemberDailyCap: null,
        activeMemberCap: null,
        fallbackMessage: null,
      }),
    });
    expect(response.body.item).toMatchObject({ regionKey: "texas", name: "Texas", mode: "PUBLIC" });
  });

  it("repairs all Texas controls when an admin saves the public mode", async () => {
    const response = await request(app)
      .post("/api/admin/pilot/texas/mode")
      .send({ mode: "PUBLIC" })
      .expect(200);

    expect(prismaRegionUpdateMock).toHaveBeenCalledWith({
      where: { regionKey: "texas" },
      data: expect.objectContaining({
        mode: "PUBLIC",
        regionEnabled: true,
        admitsPaused: false,
        invitesPaused: false,
        newMemberDailyCap: null,
        activeMemberCap: null,
        fallbackMessage: null,
      }),
    });
    expect(response.body.item).toMatchObject({
      regionKey: "texas",
      mode: "PUBLIC",
      regionEnabled: true,
      admitsPaused: false,
      invitesPaused: false,
      newMemberDailyCap: null,
      activeMemberCap: null,
    });
  });

  it("keeps future non-Texas region controls mutable", async () => {
    const futureRegion = {
      ...texasRegion,
      regionKey: "austin",
      name: "Austin",
      mode: "INVITE_ONLY",
      regionEnabled: true,
      admitsPaused: false,
      invitesPaused: false,
      newMemberDailyCap: 25,
      activeMemberCap: 150,
    };
    getRegionLaunchConfigMock.mockResolvedValueOnce(futureRegion);
    prismaRegionUpdateMock.mockResolvedValueOnce(futureRegion);

    const response = await request(app)
      .post("/api/admin/pilot/austin/mode")
      .send({ mode: "INVITE_ONLY" })
      .expect(200);

    expect(prismaRegionUpdateMock).toHaveBeenCalledWith({
      where: { regionKey: "austin" },
      data: { mode: "INVITE_ONLY", updatedByAdminId: "admin-test" },
    });
    expect(response.body.item).toMatchObject({ regionKey: "austin", mode: "INVITE_ONLY" });
  });
});
