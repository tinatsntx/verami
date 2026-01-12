import type { RequestHandler } from "express";

import { prisma } from "../db/prisma";
import { isMembershipActive } from "../services/membershipService";
import { AppError, asyncHandler } from "./errors";

export function requireMembership(): RequestHandler {
  return asyncHandler(async (req, _res, next) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });

    if (!user || !isMembershipActive(user)) {
      throw new AppError(403, "FORBIDDEN", "Membership required", { reason: "membership_required" });
    }

    (req as any).membershipUser = user;
    next();
  });
}
