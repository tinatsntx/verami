import type { NextFunction, Request, Response } from "express";

import { prisma } from "../db/prisma";
import { launchGateConfig } from "../config/launchGate";
import { getRegionLaunchConfig, isInviteRequired, isWaitlistOnly } from "../services/launchConfig";
import { consumeInviteToken, validateInviteToken } from "../services/inviteService";

type LaunchUser = {
  launchMode: string | null;
  launchRiskFlags: unknown;
  inviteConsumedAt: Date | null;
  inviteId: string | null;
};

const normalizeRiskFlags = (value: unknown): string[] => {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value.filter((entry): entry is string => typeof entry === "string");
  }
  return [];
};

const readInviteToken = (req: Request): string | null => {
  const header = req.headers["x-invite-token"];
  if (typeof header === "string") {
    const trimmed = header.trim();
    return trimmed.length ? trimmed : null;
  }
  if (Array.isArray(header) && header.length) {
    const trimmed = header[0].trim();
    return trimmed.length ? trimmed : null;
  }
  return null;
};

export const requireLaunchAccess = (regionKey: string = launchGateConfig.pilotRegionKey) => {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const skipLaunchGate =
      process.env.NODE_ENV !== "production" || process.env.SKIP_LAUNCH_GATE === "1";
    if (skipLaunchGate) {
      next();
      return;
    }

    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ ok: false, error: "unauthorized" });
      return;
    }

    const region = await getRegionLaunchConfig(regionKey);
    const pilotRegionName = region.name;

    if (isWaitlistOnly(region.mode)) {
      res.status(403).json({
        ok: false,
        code: "WAITLIST_ONLY",
        pilotRegionName,
        waitlistUrl: "/waitlist",
      });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { launchMode: true, launchRiskFlags: true, inviteConsumedAt: true, inviteId: true },
    }) as LaunchUser | null;

    if (!user?.launchMode || user.launchMode === "UNKNOWN") {
      res.status(428).json({
        ok: false,
        code: "GEO_REQUIRED",
        pilotRegionName,
      });
      return;
    }

    if (user.launchMode !== "IN_PILOT") {
      res.status(403).json({
        ok: false,
        code: "OUT_OF_PILOT",
        pilotRegionName,
        waitlistUrl: "/waitlist",
      });
      return;
    }

    if (isInviteRequired(region.mode)) {
      if (user.inviteConsumedAt && user.inviteId) {
        return next();
      }

      const inviteToken = readInviteToken(req);
      if (!inviteToken) {
        res.status(403).json({ ok: false, code: "INVITE_REQUIRED" });
        return;
      }

      const validation = await validateInviteToken(inviteToken);
      if (!validation.valid) {
        res.status(403).json({ ok: false, code: "INVITE_INVALID", reason: validation.reason });
        return;
      }

      const consumed = await consumeInviteToken(inviteToken, userId);
      if (!consumed.valid) {
        res.status(403).json({ ok: false, code: "INVITE_INVALID", reason: consumed.reason });
        return;
      }
    }

    next();
  };
};

export const requireLaunchGate = () => requireLaunchAccess();

export const requireHighTrust = () => {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const skipLaunchGate =
      process.env.NODE_ENV !== "production" || process.env.SKIP_LAUNCH_GATE === "1";
    if (skipLaunchGate) {
      next();
      return;
    }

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
