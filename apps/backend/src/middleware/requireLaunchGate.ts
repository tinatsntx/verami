import type { NextFunction, Request, Response } from "express";

import { prisma } from "../db/prisma";
import { launchGateConfig } from "../config/launchGate";

type LaunchUser = {
  launchMode: string | null;
  launchRiskFlags: unknown;
};

const normalizeRiskFlags = (value: unknown): string[] => {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value.filter((entry): entry is string => typeof entry === "string");
  }
  return [];
};

export const requireLaunchGate = () => {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ ok: false, error: "unauthorized" });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { launchMode: true, launchRiskFlags: true },
    }) as LaunchUser | null;

    if (!user?.launchMode || user.launchMode === "UNKNOWN") {
      res.status(428).json({
        ok: false,
        code: "GEO_REQUIRED",
        pilotRegionName: launchGateConfig.pilotRegionName,
      });
      return;
    }

    if (user.launchMode !== "IN_PILOT") {
      res.status(403).json({
        ok: false,
        code: "OUT_OF_PILOT",
        pilotRegionName: launchGateConfig.pilotRegionName,
        waitlistUrl: "/waitlist",
      });
      return;
    }

    next();
  };
};

export const requireHighTrust = () => {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ ok: false, error: "unauthorized" });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { launchRiskFlags: true },
    }) as LaunchUser | null;

    const riskFlags = normalizeRiskFlags(user?.launchRiskFlags);
    if (riskFlags.includes("GPS_IP_MISMATCH")) {
      res.status(403).json({
        ok: false,
        code: "ADDITIONAL_VERIFICATION_REQUIRED",
      });
      return;
    }

    next();
  };
};
