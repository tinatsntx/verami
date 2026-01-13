import type { NextFunction, Request, Response } from "express";

import { prisma } from "../db/prisma";
import { launchGateConfig } from "../config/launchGate";
import { getRegionLaunchConfig, isInviteRequired, isWaitlistOnly } from "../services/launchConfig";
import { consumeInviteToken, validateInviteToken } from "../services/inviteService";
import { AppError, asyncHandler } from "./errors";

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
  return asyncHandler(async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const skipLaunchGate =
      process.env.NODE_ENV !== "production" || process.env.SKIP_LAUNCH_GATE === "1";
    if (skipLaunchGate) {
      next();
      return;
    }

    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
    }

    const region = await getRegionLaunchConfig(regionKey);
    const pilotRegionName = region.name;

    if (isWaitlistOnly(region.mode)) {
      throw new AppError(403, "FORBIDDEN", "Pilot is waitlist-only", {
        reason: "WAITLIST_ONLY",
        pilotRegionName,
        waitlistUrl: "/waitlist",
      });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { launchMode: true, launchRiskFlags: true, inviteConsumedAt: true, inviteId: true },
    }) as LaunchUser | null;

    if (!user?.launchMode || user.launchMode === "UNKNOWN") {
      throw new AppError(428, "PRECONDITION_REQUIRED", "Launch check required", {
        reason: "GEO_REQUIRED",
        pilotRegionName,
      });
    }

    const inviteRequired = isInviteRequired(region.mode);
    const inviteToken = readInviteToken(req);
    const hasInvite = Boolean(user.inviteConsumedAt && user.inviteId);

    const attemptInvite = async (): Promise<"accepted" | "missing" | "invalid"> => {
      if (hasInvite) {
        return "accepted";
      }
      if (!inviteToken) {
        return "missing";
      }
      const validation = await validateInviteToken(inviteToken);
      if (!validation.valid) {
        console.info("[launch] invite rejected", { userId, reason: validation.reason });
        return "invalid";
      }
      const consumed = await consumeInviteToken(inviteToken, userId);
      if (!consumed.valid) {
        console.info("[launch] invite consume failed", { userId, reason: consumed.reason });
        return "invalid";
      }
      return "accepted";
    };

    if (user.launchMode === "IN_PILOT") {
      if (inviteRequired) {
        const inviteState = await attemptInvite();
        if (inviteState === "missing") {
          throw new AppError(403, "FORBIDDEN", "Invite required", { reason: "INVITE_REQUIRED" });
        }
        if (inviteState === "invalid") {
          throw new AppError(403, "FORBIDDEN", "Invite invalid", { reason: "INVITE_INVALID" });
        }
      }
      return next();
    }

    const inviteState = await attemptInvite();
    if (inviteState === "accepted") {
      return next();
    }
    if (inviteState === "invalid") {
      throw new AppError(403, "FORBIDDEN", "Invite invalid", { reason: "INVITE_INVALID" });
    }

    throw new AppError(403, "FORBIDDEN", "Outside pilot region", {
      reason: "OUT_OF_PILOT",
      pilotRegionName,
      waitlistUrl: "/waitlist",
    });
  });
};

export const requireLaunchGate = () => requireLaunchAccess();

export const requireHighTrust = () => {
  return asyncHandler(async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const skipLaunchGate =
      process.env.NODE_ENV !== "production" || process.env.SKIP_LAUNCH_GATE === "1";
    if (skipLaunchGate) {
      next();
      return;
    }

    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { launchRiskFlags: true },
    }) as LaunchUser | null;

    const riskFlags = normalizeRiskFlags(user?.launchRiskFlags);
    if (riskFlags.includes("GPS_IP_MISMATCH")) {
      throw new AppError(403, "FORBIDDEN", "Additional verification required", {
        reason: "ADDITIONAL_VERIFICATION_REQUIRED",
      });
    }

    next();
  });
};
