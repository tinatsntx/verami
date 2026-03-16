import type { RequestHandler } from "express";
import { Prisma } from "../prismaClient";

import { prisma } from "../db/prisma";
import { isGodModeRequest } from "../services/godMode";
import { isMembershipActive } from "../services/membershipService";
import { AppError, asyncHandler } from "./errors";

type MembershipLookup = {
  planStatus: string | null;
  membershipActiveUntil?: Date | null;
  launchRiskFlags?: unknown;
  selfieStatus?: string | null;
};

const isMissingColumnError = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2022";

export function requireMembership(): RequestHandler {
  return asyncHandler(async (req, _res, next) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
    }
    if (await isGodModeRequest(req)) {
      next();
      return;
    }

    let user: MembershipLookup | null = null;
    try {
      user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          planStatus: true,
          membershipActiveUntil: true,
          launchRiskFlags: true,
          selfieStatus: true,
        },
      });
    } catch (error) {
      if (!isMissingColumnError(error)) {
        throw error;
      }
      try {
        user = await prisma.user.findUnique({
          where: { id: userId },
          select: {
            planStatus: true,
            membershipActiveUntil: true,
          },
        });
      } catch (fallbackError) {
        if (!isMissingColumnError(fallbackError)) {
          throw fallbackError;
        }
        try {
          user = await prisma.user.findUnique({
            where: { id: userId },
            select: {
              planStatus: true,
            },
          });
        } catch (finalFallbackError) {
          if (!isMissingColumnError(finalFallbackError)) {
            throw finalFallbackError;
          }
          user = null;
        }
      }
    }

    if (
      !user ||
      !isMembershipActive({
        planStatus: user.planStatus ?? "inactive",
        membershipActiveUntil: user.membershipActiveUntil ?? null,
      })
    ) {
      throw new AppError(403, "FORBIDDEN", "Membership required", { reason: "membership_required" });
    }

    if ("launchRiskFlags" in user || "selfieStatus" in user) {
      (req as any).membershipUser = {
        launchRiskFlags: user.launchRiskFlags ?? null,
        selfieStatus: user.selfieStatus ?? null,
      };
    }
    next();
  });
}
