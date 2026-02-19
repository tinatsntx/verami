import type { RequestHandler } from "express";

import { prisma } from "../db/prisma";
import { isGodModeRequest } from "../services/godMode";
import { isVpnLikely, normalizeRiskFlags, requiresStepUp, scoreLaunchRisk } from "../services/launchRisk";
import { AppError, asyncHandler } from "./errors";

type RiskUser = {
  launchRiskFlags: unknown;
  selfieStatus: string | null;
};

export function requireStepUpVerification(): RequestHandler {
  return asyncHandler(async (req, _res, next) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
    }
    if (await isGodModeRequest(req)) {
      next();
      return;
    }

    const membershipUser = (req as any).membershipUser as RiskUser | undefined;
    const user =
      membershipUser ??
      (await prisma.user.findUnique({
        where: { id: userId },
        select: { launchRiskFlags: true, selfieStatus: true },
      }));

    if (!user) {
      throw new AppError(404, "NOT_FOUND", "User not found", { reason: "user_not_found" });
    }

    const riskFlags = normalizeRiskFlags(user.launchRiskFlags);
    const riskScore = scoreLaunchRisk(riskFlags);
    if (!requiresStepUp(riskFlags, riskScore)) {
      next();
      return;
    }

    if (user.selfieStatus === "approved") {
      next();
      return;
    }

    const requestId = (req as any).requestId ?? null;
    console.info("[launch] step-up blocked", {
      requestId,
      userId,
      riskFlags,
      riskScore,
      vpnLikely: isVpnLikely(riskFlags),
      selfieStatus: user.selfieStatus ?? null,
    });

    throw new AppError(403, "FORBIDDEN", "Selfie verification required", {
      reason: "step_up_verification_required",
      riskFlags,
      riskScore,
      vpnLikely: isVpnLikely(riskFlags),
      selfieStatus: user.selfieStatus ?? null,
    });
  });
}
