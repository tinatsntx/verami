import type { RequestHandler } from "express";

import { prisma } from "../db/prisma";
import { ACTIVE_MEMBERSHIP_STATUSES, normalizeMembershipStatus } from "../services/membershipService";

function normalizeValue(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

function extractEmail(req: any): string | null {
  return (
    normalizeValue(req.body?.email) ||
    normalizeValue(req.query?.email) ||
    normalizeValue(req.params?.email) ||
    normalizeValue(req.headers["x-user-email"])
  );
}

function extractUserId(req: any): string | null {
  return (
    normalizeValue(req.body?.userId) ||
    normalizeValue(req.query?.userId) ||
    normalizeValue(req.params?.userId) ||
    normalizeValue(req.headers["x-user-id"])
  );
}

export function requireMembership(): RequestHandler {
  return async (req, res, next) => {
    if (process.env.NODE_ENV === "test") {
      return next();
    }
    try {
      const userId = extractUserId(req);
      const email = extractEmail(req);
      if (!userId && !email) {
        return res.status(403).json({ ok: false, error: "membership_required" });
      }
      const user = userId
        ? await prisma.user.findUnique({ where: { id: userId } })
        : await prisma.user.findUnique({ where: { email: email!.toLowerCase() } });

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
