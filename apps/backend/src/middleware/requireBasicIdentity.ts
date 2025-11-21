import type { RequestHandler } from "express";

import { prisma } from "../db/prisma";

function extractUserId(req: any): string | null {
  return (
    req.body?.userId ||
    req.params?.userId ||
    req.query?.userId ||
    req.headers["x-user-id"] ||
    null
  );
}

export function requireBasicIdentity(): RequestHandler {
  return async (req, res, next) => {
    try {
      const userId = extractUserId(req);
      if (!userId || typeof userId !== "string") {
        return res.status(400).json({ ok: false, error: "user_required" });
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
