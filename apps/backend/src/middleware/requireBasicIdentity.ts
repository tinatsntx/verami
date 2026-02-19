import type { RequestHandler } from "express";

import { prisma } from "../db/prisma";
import { isGodModeRequest } from "../services/godMode";
import { isPhoneVerified } from "../services/phoneVerificationState";
import { AppError, asyncHandler } from "./errors";

export function requireBasicIdentity(): RequestHandler {
  return asyncHandler(async (req, _res, next) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
    }
    if (await isGodModeRequest(req)) {
      next();
      return;
    }
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        phoneVerified: true,
        phoneVerifiedAt: true,
        selfieStatus: true,
        phoneVerification: {
          select: {
            status: true,
            verifiedAt: true,
          },
        },
      },
    });
    if (!user) {
      throw new AppError(404, "NOT_FOUND", "User not found", { reason: "user_not_found" });
    }
    if (
      !isPhoneVerified({
        phoneVerified: user.phoneVerified,
        phoneVerifiedAt: user.phoneVerifiedAt,
        phoneVerification: user.phoneVerification,
      })
    ) {
      throw new AppError(403, "FORBIDDEN", "Phone verification required", { reason: "phone_verification_required" });
    }
    if (user.selfieStatus !== "approved") {
      throw new AppError(403, "FORBIDDEN", "Selfie verification required", {
        reason: "selfie_verification_required",
        selfieStatus: user.selfieStatus,
      });
    }
    next();
  });
}
