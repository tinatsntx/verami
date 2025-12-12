import type { RequestHandler } from "express";

import { prisma } from "../db/prisma";
import { ACTIVE_MEMBERSHIP_STATUSES, normalizeMembershipStatus } from "../services/membershipService";

export function requireMembership(): RequestHandler {
  return async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ ok: false, error: "unauthorized" });
      }

      const user = await prisma.user.findUnique({ where: { id: userId } });

      if (!user) {
        return res.status(403).json({ ok: false, error: "membership_required" });
      }
      const status = normalizeMembershipStatus(user.planStatus);
      if (!ACTIVE_MEMBERSHIP_STATUSES.has(status)) {
        return res.status(403).json({ ok: false, error: "membership_required" });
      }
      (req as any).membershipUser = user;
      next();
    } catch (error: any) {
      console.error("[duet] membership middleware error:", error?.message || error);
      res.status(500).json({ ok: false, error: "membership_check_failed" });
    }
  };
}
