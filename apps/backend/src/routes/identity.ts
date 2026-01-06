import { Router, type Request } from "express";
import { z } from "zod";
import multer from "multer";
import { randomBytes } from "crypto";

import { prisma } from "../db/prisma";
import { validate } from "../middleware/validate";
import { requireAdmin } from "../middleware/adminAuth";
import { normalizePhoneNumber, sendVerificationCode, checkVerificationCode } from "../services/twilioVerify.js";
import { uploadSelfie } from "../services/selfieStorage.js";
import { enqueueSelfieAutoReview } from "../services/selfieAutoReview.js";
import { maybeHandleAcceptedUser } from "../services/referralProgram";

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const selfieUpload = upload.single("file");

function parseOrigins(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function pickSelfieCaptureBase(req: Request): string {
  const origin = req.get("origin")?.trim();
  const allowedEnv = parseOrigins(process.env.ALLOWED_ORIGINS ?? process.env.FRONTEND_ORIGIN);
  const extraAllowed = [
    "https://duet-concierge-web.onrender.com",
    "https://verami-intake-web-node.onrender.com",
    "https://verami.app",
    "https://www.verami.app",
    "https://intake.verami.app"
  ];

  const allowlist = new Set<string>([...allowedEnv, ...extraAllowed]);
  if (process.env.NODE_ENV !== "production") {
    ["http://127.0.0.1:5173", "http://localhost:5173", "http://127.0.0.1:4173", "http://localhost:4173"].forEach(
      (candidate) => allowlist.add(candidate),
    );
  }

  if (origin && allowlist.has(origin)) {
    return origin;
  }

  return (
    process.env.SELFIE_CAPTURE_BASE_URL ??
    process.env.FRONTEND_ORIGIN ??
    process.env.APP_URL ??
    "https://duet-concierge-web.onrender.com"
  );
}

const phoneStartSchema = z.object({
  phoneNumber: z.string().min(6),
});

const phoneCheckSchema = z.object({
  phoneNumber: z.string().min(6),
  code: z.string().min(3),
});

const selfieSessionSchema = z.object({});

router.post("/phone/start", validate(phoneStartSchema), async (req, res) => {
  try {
    const { phoneNumber } = req.body as z.infer<typeof phoneStartSchema>;
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }
    const normalized = normalizePhoneNumber(phoneNumber);
    if (!normalized) {
      return res.status(400).json({ ok: false, error: "invalid_phone" });
    }
    await prisma.user.update({
      where: { id: userId },
      data: { phoneNumber: normalized, phoneVerified: false },
    });
    await sendVerificationCode(normalized);
    res.json({ ok: true });
  } catch (error: any) {
    console.error("[identity] phone start error:", error?.message || error);
    res.status(500).json({ ok: false, error: "phone_verification_failed" });
  }
});

router.post("/phone/check", validate(phoneCheckSchema), async (req, res) => {
  try {
    const { phoneNumber, code } = req.body as z.infer<typeof phoneCheckSchema>;
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }
    const normalized = normalizePhoneNumber(phoneNumber);
    if (!normalized) {
      return res.status(400).json({ ok: false, error: "invalid_phone" });
    }
    const valid = await checkVerificationCode(normalized, code);
    if (!valid) {
      return res.status(400).json({ ok: false, error: "invalid_code" });
    }
    await prisma.user.update({
      where: { id: userId },
      data: {
        phoneNumber: normalized,
        phoneVerified: true,
        phoneVerifiedAt: new Date(),
      },
    });
    console.info("[identity] phone verified", { userId, phoneNumber: normalized });
    await maybeHandleAcceptedUser(userId);
    res.json({ ok: true, phoneVerified: true });
  } catch (error: any) {
    console.error("[identity] phone check error:", error?.message || error);
    res.status(500).json({ ok: false, error: "phone_verification_failed" });
  }
});

router.post("/selfie/session", validate(selfieSessionSchema), async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return res.status(404).json({ ok: false, error: "user_not_found" });
    }
    const token = randomBytes(6).toString("hex");
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
    await prisma.selfieVerificationSession.create({
      data: {
        userId,
        token,
        expiresAt,
      },
    });
    const captureBase = pickSelfieCaptureBase(req).replace(/\/+$/, "");
    const encodedToken = encodeURIComponent(token);
    const captureUrl = captureBase.endsWith("/verify/selfie")
      ? `${captureBase}?token=${encodedToken}`
      : `${captureBase}/verify/selfie?token=${encodedToken}`;
    res.json({ ok: true, token, captureUrl });
  } catch (error: any) {
    console.error("[identity] selfie session error:", error?.message || error);
    res.status(500).json({ ok: false, error: "selfie_session_failed" });
  }
});

router.get("/selfie/session/:token", async (req, res) => {
  try {
    const token = req.params.token;
    const session = await prisma.selfieVerificationSession.findUnique({ where: { token } });
    if (!session || session.status !== "active" || session.expiresAt < new Date()) {
      return res.status(404).json({ ok: false, error: "session_invalid" });
    }
    res.json({ ok: true });
  } catch (error: any) {
    console.error("[identity] selfie session lookup error:", error?.message || error);
    res.status(500).json({ ok: false, error: "session_lookup_failed" });
  }
});

router.post(
  "/selfie/upload",
  selfieUpload as any,
  async (req, res) => {
    try {
      const token = req.body?.token;
      const session = await prisma.selfieVerificationSession.findUnique({ where: { token } });
      if (!session || session.status !== "active" || session.expiresAt < new Date()) {
        return res.status(400).json({ ok: false, error: "session_invalid" });
      }
      const file = req.file;
      if (!file) {
        return res.status(400).json({ ok: false, error: "file_required" });
      }
      if (!["image/jpeg", "image/png"].includes(file.mimetype)) {
        return res.status(400).json({ ok: false, error: "unsupported_type" });
      }
      const storagePath = await uploadSelfie(session.userId, file);
      await prisma.$transaction([
        prisma.selfieVerificationSession.update({
          where: { token },
          data: {
            status: "completed",
            selfieUrl: storagePath,
            completedAt: new Date(),
          },
        }),
        prisma.user.update({
          where: { id: session.userId },
          data: {
            selfieStatus: "pending",
            selfieUrl: storagePath,
            selfieUploadedAt: new Date(),
            selfieLastCheckedAt: null,
            selfieReviewReason: null,
          },
        }),
      ]);
      console.info("[identity] selfie uploaded", { userId: session.userId, token, selfieUrl: storagePath });

      if (process.env.AUTO_VERIFY_SELFIES === "1") {
        enqueueSelfieAutoReview({
          userId: session.userId,
          selfieKey: storagePath,
          requestId: (req as any).requestId,
        });
      }

      res.json({ ok: true, status: "pending" });
    } catch (error: any) {
      console.error("[identity] selfie upload error:", error?.message || error);
      res.status(500).json({ ok: false, error: "selfie_upload_failed" });
    }
  },
);

router.get("/status", async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return res.status(404).json({ ok: false, error: "user_not_found" });
    }
    res.json({
      ok: true,
      phoneVerified: user.phoneVerified,
      phoneVerifiedAt: user.phoneVerifiedAt,
      selfieStatus: user.selfieStatus,
      selfieReviewReason: user.selfieReviewReason,
    });
  } catch (error: any) {
    console.error("[identity] status error:", error?.message || error);
    res.status(500).json({ ok: false, error: "status_failed" });
  }
});

router.get("/admin/selfies/pending", requireAdmin, async (_req, res) => {
  try {
    const users = await prisma.user.findMany({
      where: { selfieStatus: { in: ["pending", "needs_manual_review"] } },
      select: {
        id: true,
        email: true,
        selfieUrl: true,
        selfieUploadedAt: true,
        selfieStatus: true,
        selfieReviewReason: true,
        selfieLastCheckedAt: true,
      },
      orderBy: { selfieUploadedAt: "desc" },
    });
    res.json({ ok: true, users });
  } catch (error: any) {
    console.error("[identity] admin pending error:", error?.message || error);
    res.status(500).json({ ok: false, error: "admin_list_failed" });
  }
});

router.post("/admin/selfies/:userId/approve", requireAdmin, async (req, res) => {
  try {
    const userId = req.params.userId;
    await prisma.user.update({
      where: { id: userId },
      data: {
        selfieStatus: "approved",
        selfieReviewReason: "manual_approved",
        selfieLastCheckedAt: new Date(),
      },
    });
    console.info("[identity] selfie approved (admin)", { userId, actor: (req as any).adminUser });
    await maybeHandleAcceptedUser(userId);
    res.json({ ok: true });
  } catch (error: any) {
    console.error("[identity] admin approve error:", error?.message || error);
    res.status(500).json({ ok: false, error: "admin_update_failed" });
  }
});

router.post("/admin/selfies/:userId/reject", requireAdmin, async (req, res) => {
  try {
    const userId = req.params.userId;
    const reason = req.body?.reason ?? "manual_rejected";
    await prisma.user.update({
      where: { id: userId },
      data: {
        selfieStatus: "rejected",
        selfieReviewReason: reason,
        selfieLastCheckedAt: new Date(),
      },
    });
    console.info("[identity] selfie rejected (admin)", { userId, actor: (req as any).adminUser, reason });
    res.json({ ok: true });
  } catch (error: any) {
    console.error("[identity] admin reject error:", error?.message || error);
    res.status(500).json({ ok: false, error: "admin_update_failed" });
  }
});

export { router };
