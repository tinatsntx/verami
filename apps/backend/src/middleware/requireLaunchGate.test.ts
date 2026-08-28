import type { NextFunction, Request, RequestHandler, Response } from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "../db/prisma";
import { Prisma } from "../prismaClient";
import * as launchConfig from "../services/launchConfig";
import * as pilotHealth from "../services/pilotHealth";
import { requireLaunchAccess, requireRcfaComplete } from "./requireLaunchGate";

const TEXAS_CONTROLS = {
  regionKey: "texas",
  name: "Texas",
  centerLat: 31,
  centerLng: -99.9,
  radiusMiles: 40,
  mode: "WAITLIST_ONLY",
  regionEnabled: false,
  admitsPaused: true,
  invitesPaused: true,
  newMemberDailyCap: 1,
  activeMemberCap: 1,
  fallbackMessage: "Admissions are closed",
  updatedAt: new Date(),
  updatedByAdminId: null,
  autoPromoteEnabled: false,
  promoteCriteriaJson: null,
  zipPrefixesJson: [],
  pilotCitiesJson: [],
} as any;

const runMiddleware = (handler: RequestHandler, req: Request): Promise<void> =>
  new Promise((resolve, reject) => {
    handler(req, {} as Response, ((error?: unknown) => {
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    }) as NextFunction);
  });

describe("requireLaunchAccess", () => {
  const regionMock = vi.spyOn(launchConfig, "getRegionLaunchConfig");
  const userFindUniqueMock = vi.spyOn(prisma.user, "findUnique");
  const userUpdateMock = vi.spyOn(prisma.user, "update");
  const activeCountMock = vi.spyOn(pilotHealth, "getPilotActiveMemberCount");
  const newCountMock = vi.spyOn(pilotHealth, "getPilotNewMemberCountToday");

  beforeEach(() => {
    regionMock.mockResolvedValue(TEXAS_CONTROLS);
    userFindUniqueMock.mockResolvedValue({
      email: "member@example.com",
      launchMode: "OUT_OF_PILOT",
      launchRiskFlags: null,
      inviteConsumedAt: null,
      inviteId: null,
      valuesMap: { map: { state: "TX" } },
    } as any);
    userUpdateMock.mockResolvedValue({} as any);
    activeCountMock.mockResolvedValue(1);
    newCountMock.mockResolvedValue(1);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("allows a returning Texas member through paused, invite-only, and capped controls", async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";

    try {
      const req = {
        headers: {},
        socket: { remoteAddress: "198.51.100.7" },
        user: { id: "00000000-0000-4000-8000-000000000009" },
      } as unknown as Request;

      await runMiddleware(requireLaunchAccess(), req);

      expect(userUpdateMock).toHaveBeenCalledWith({
        where: { id: req.user?.id },
        data: expect.objectContaining({
          launchMode: "IN_PILOT",
          launchRegionKey: "texas",
        }),
      });
      expect(activeCountMock).not.toHaveBeenCalled();
      expect(newCountMock).not.toHaveBeenCalled();
    } finally {
      process.env.NODE_ENV = previousNodeEnv;
    }
  });
});

describe("requireRcfaComplete", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("fails closed when the RCFA status schema cannot be queried", async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    const previousFlag = process.env.FEATURE_RCFA_ENABLED;
    process.env.NODE_ENV = "production";
    process.env.FEATURE_RCFA_ENABLED = "true";
    vi.spyOn(prisma.user, "findUnique").mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("missing rcfa_status", {
        code: "P2022",
        clientVersion: "5.22.0",
      }),
    );

    try {
      const req = {
        headers: {},
        user: { id: "00000000-0000-4000-8000-000000000009" },
      } as unknown as Request;

      await expect(runMiddleware(requireRcfaComplete(), req)).rejects.toMatchObject({
        statusCode: 503,
        code: "RCFA_UNAVAILABLE",
        details: { reason: "RCFA_STATUS_SCHEMA_UNAVAILABLE", retryable: true },
      });
    } finally {
      process.env.NODE_ENV = previousNodeEnv;
      process.env.FEATURE_RCFA_ENABLED = previousFlag;
    }
  });
});
