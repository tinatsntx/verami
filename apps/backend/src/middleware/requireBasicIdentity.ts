import type { RequestHandler } from "express";

import { prisma } from "../db/prisma";

export function requireBasicIdentity(): RequestHandler {
  return async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ ok: false, error: "unauthorized" });
      }
      const user = await prisma.user.findUnique({ where: { id: userId } });
      if (!user) {
        return res.status(404).json({ ok: false, error: "user_not_found" });
      }
      if (!user.phoneVerified) {
        return res.status(403).json({ ok: false, error: "phone_verification_required" });
      }
      if (user.selfieStatus !== "approved") {
        return res.status(403).json({
          ok: false,
          error: "selfie_verification_required",
          selfieStatus: user.selfieStatus,
        });
      }
      next();
    } catch (error: any) {
      console.error("[identity] membership guard error:", error?.message || error);
      res.status(500).json({ ok: false, error: "identity_guard_failed" });
    }
  };
}
