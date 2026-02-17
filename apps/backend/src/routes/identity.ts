import { Router, type Request } from "express";
import { z } from "zod";
import multer from "multer";
import { randomBytes } from "crypto";

import { prisma } from "../db/prisma";
import { AppError, asyncHandler } from "../middleware/errors";
import { validateBody, validateParams } from "../middleware/validate";
import { requireAdmin } from "../middleware/adminAuth";
import { normalizePhoneNumber, sendVerificationCode, checkVerificationCode } from "../services/twilioVerify.js";
import { uploadSelfie } from "../services/selfieStorage.js";
import { enqueueSelfieAutoReview } from "../services/selfieAutoReview.js";
import { emitUserVerificationUpdated } from "../services/domainEvents";
import { isVpnLikely, normalizeRiskFlags, requiresStepUp, scoreLaunchRisk } from "../services/launchRisk";
import { maybeHandleAcceptedUser } from "../services/referralProgram";
import {
  evaluateSelfieAgeGate,
  getSelfieAgeGateState,
  recordSelfieAgeGateResult,
  selfieAgeGateEnabled,
} from "../services/selfieAgeGate";

const router = Router();
const publicRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const selfieUpload = upload.single("file");

const handleSelfieUpload = (req: any, res: any, next: any) => {
  selfieUpload(req, res, (err: unknown) => {
    if (!err) {
      return next();
    }
    if (err instanceof multer.MulterError) {
      const isTooLarge = err.code === "LIMIT_FILE_SIZE";
      return next(
        new AppError(
          413,
          "PAYLOAD_TOO_LARGE",
          isTooLarge ? "Selfie image is too large. Please retake the photo." : "Could not upload that selfie.",
          {
            reason: isTooLarge ? "file_too_large" : "upload_error",
            retryable: isTooLarge,
          },
        ),
      );
    }
    return next(err);
  });
};

function parseOrigins(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function parseBooleanEnv(value: string | undefined): boolean | null {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) {
    return true;
  }
  if (["0", "false", "no", "off"].includes(normalized)) {
    return false;
  }
  return null;
}

function isSelfieAutoReviewEnabled(): boolean {
  const explicit = parseBooleanEnv(process.env.AUTO_VERIFY_SELFIES);
  if (explicit !== null) {
    return explicit;
  }
  // Keep local/dev deterministic unless explicitly enabled, but default to on in production.
  return process.env.NODE_ENV === "production";
}

const SELFIE_AUTO_REVIEW_ENABLED = isSelfieAutoReviewEnabled();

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

const selfieSessionSchema = z
  .object({
    userId: z.string().optional(),
  })
  .strict();

router.post("/phone/start", validateBody(phoneStartSchema), asyncHandler(async (req, res) => {
  const { phoneNumber } = req.body as z.infer<typeof phoneStartSchema>;
  const userId = req.user?.id;
  if (!userId) {
    throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
  }
  const normalized = normalizePhoneNumber(phoneNumber);
  if (!normalized) {
    throw new AppError(400, "VALIDATION_ERROR", "Invalid phone number", {
      reason: "invalid_phone",
      fields: { phoneNumber: ["Enter a valid phone number."] },
    });
  }
  await prisma.user.update({
    where: { id: userId },
    data: { phoneNumber: normalized, phoneVerified: false },
  });
  try {
    await sendVerificationCode(normalized);
  } catch (error: any) {
    console.error("[identity] phone start error:", error?.message || error);
    throw new AppError(503, "UPSTREAM_UNAVAILABLE", "Phone verification is temporarily unavailable. Please try again.", {
      reason: error?.code ?? error?.message ?? "phone_verification_failed",
      service: "twilio",
      retryable: true,
    });
  }
  res.json({ ok: true });
}));

router.post("/phone/check", validateBody(phoneCheckSchema), asyncHandler(async (req, res) => {
  const { phoneNumber, code } = req.body as z.infer<typeof phoneCheckSchema>;
  const userId = req.user?.id;
  if (!userId) {
    throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
  }
  const normalized = normalizePhoneNumber(phoneNumber);
  if (!normalized) {
    throw new AppError(400, "VALIDATION_ERROR", "Invalid phone number", {
      reason: "invalid_phone",
      fields: { phoneNumber: ["Enter a valid phone number."] },
    });
  }
  let valid = false;
  try {
    valid = await checkVerificationCode(normalized, code);
  } catch (error: any) {
    console.error("[identity] phone check error:", error?.message || error);
    throw new AppError(503, "UPSTREAM_UNAVAILABLE", "Phone verification is temporarily unavailable. Please try again.", {
      reason: error?.code ?? error?.message ?? "phone_verification_failed",
      service: "twilio",
      retryable: true,
    });
  }
  if (!valid) {
    throw new AppError(400, "VALIDATION_ERROR", "Invalid verification code", {
      reason: "invalid_code",
      fields: { code: ["Enter the 6-digit code we sent you."] },
    });
  }
  const verifiedAt = new Date();
  await prisma.$transaction(async (tx) => {
    const previous = await tx.user.findUnique({
      where: { id: userId },
      select: { phoneVerified: true, selfieStatus: true },
    });

    await tx.user.update({
      where: { id: userId },
      data: {
        phoneNumber: normalized,
        phoneVerified: true,
        phoneVerifiedAt: verifiedAt,
      },
    });

    if (previous && !previous.phoneVerified) {
      await emitUserVerificationUpdated(tx, {
        userId,
        phoneVerified: true,
        selfieStatus: previous.selfieStatus ?? null,
        previous: {
          phoneVerified: previous.phoneVerified,
          selfieStatus: previous.selfieStatus ?? null,
        },
        source: "phone_check",
      });
    }
  });
  console.info("[identity] phone verified", { userId, phoneNumber: normalized });
  await maybeHandleAcceptedUser(userId);
  res.json({ ok: true, phoneVerified: true });
}));

router.post("/selfie/session", validateBody(selfieSessionSchema), asyncHandler(async (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
  }
  let userExists = false;
  try {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    userExists = Boolean(user);
  } catch (error: any) {
    if (error?.code === "P2022") {
      const minimal = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true },
      });
      userExists = Boolean(minimal);
    } else {
      throw error;
    }
  }
  if (!userExists) {
    throw new AppError(404, "NOT_FOUND", "User not found", { reason: "user_not_found" });
  }
  const token = randomBytes(6).toString("hex");
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
  try {
    await prisma.selfieVerificationSession.create({
      data: {
        userId,
        token,
        status: "active",
        expiresAt,
      },
    });
  } catch (error: any) {
    if (error?.code === "P2021" || error?.code === "P2022") {
      console.error("[identity] selfie session unavailable (schema mismatch)", error?.message || error);
      throw new AppError(
        503,
        "SELFIE_UNAVAILABLE",
        "Selfie verification is temporarily unavailable. Please try again later.",
        { reason: "selfie_session_unavailable", retryable: true }
      );
    }
    throw error;
  }
  const captureBase = pickSelfieCaptureBase(req).replace(/\/+$/, "");
  const encodedToken = encodeURIComponent(token);
  const captureUrl = captureBase.endsWith("/verify/selfie")
    ? `${captureBase}?token=${encodedToken}`
    : `${captureBase}/verify/selfie?token=${encodedToken}`;
  res.json({ ok: true, token, captureUrl });
}));

const selfieSessionParamSchema = z
  .object({
    token: z.string().trim().min(1),
  })
  .strict();

publicRouter.get("/selfie/session/:token", validateParams(selfieSessionParamSchema), asyncHandler(async (req, res) => {
  const token = (req.params as { token: string }).token;
  let session: any = null;
  try {
    session = await prisma.selfieVerificationSession.findUnique({ where: { token } });
  } catch (error: any) {
    if (error?.code === "P2021" || error?.code === "P2022") {
      console.error("[identity] selfie session unavailable (schema mismatch)", error?.message || error);
      throw new AppError(
        503,
        "SELFIE_UNAVAILABLE",
        "Selfie verification is temporarily unavailable. Please try again later.",
        { reason: "selfie_session_unavailable", retryable: true }
      );
    }
    throw error;
  }
  const sessionStatus = session?.status ?? "active";
  if (!session || sessionStatus !== "active" || session.expiresAt < new Date()) {
    throw new AppError(404, "NOT_FOUND", "Session invalid", { reason: "session_invalid" });
  }
  res.json({ ok: true });
}));

publicRouter.post(
  "/selfie/upload",
  handleSelfieUpload,
  asyncHandler(async (req, res) => {
    const token = req.body?.token;
    if (!token || typeof token !== "string") {
      throw new AppError(400, "VALIDATION_ERROR", "Session token required", {
        reason: "token_required",
        fields: { token: ["Provide a valid selfie session token."] },
      });
    }
    let session: any = null;
    try {
      session = await prisma.selfieVerificationSession.findUnique({ where: { token } });
    } catch (error: any) {
      if (error?.code === "P2021" || error?.code === "P2022") {
        console.error("[identity] selfie session unavailable (schema mismatch)", error?.message || error);
        throw new AppError(
          503,
          "SELFIE_UNAVAILABLE",
          "Selfie verification is temporarily unavailable. Please try again later.",
          { reason: "selfie_session_unavailable", retryable: true }
        );
      }
      throw error;
    }
    const sessionStatus = session?.status ?? "active";
    if (!session || sessionStatus !== "active" || session.expiresAt < new Date()) {
      throw new AppError(400, "VALIDATION_ERROR", "Session invalid", {
        reason: "session_invalid",
        fields: { token: ["This selfie link has expired."] },
      });
    }
    const file = req.file;
    if (!file) {
      throw new AppError(400, "VALIDATION_ERROR", "File required", {
        reason: "file_required",
        fields: { file: ["Upload a selfie image to continue."] },
      });
    }
    if (!["image/jpeg", "image/png"].includes(file.mimetype)) {
      throw new AppError(400, "VALIDATION_ERROR", "Unsupported file type", {
        reason: "unsupported_type",
        fields: { file: ["Upload a JPEG or PNG image."] },
      });
    }
    let storagePath: string;
    try {
      storagePath = await uploadSelfie(session.userId, file);
    } catch (error: any) {
      console.error("[identity] selfie upload error:", error?.message || error);
      throw new AppError(503, "UPSTREAM_UNAVAILABLE", "Selfie upload is temporarily unavailable. Please try again.", {
        reason: error?.message ?? "selfie_upload_failed",
        service: "storage",
        retryable: true,
      });
    }
    const now = new Date();
    try {
      await prisma.selfieVerificationSession.update({
        where: { token },
        data: {
          status: "completed",
          selfieUrl: storagePath,
          completedAt: now,
        },
      });
    } catch (error: any) {
      console.error("[identity] selfie session update error:", error?.message || error);
      const code = error?.code;
      if (code === "P2021" || code === "P2022") {
        throw new AppError(
          503,
          "SELFIE_UNAVAILABLE",
          "Selfie verification is temporarily unavailable. Please try again later.",
          { reason: "selfie_schema_unavailable", retryable: true },
        );
      }
      if (code === "P2025") {
        throw new AppError(400, "VALIDATION_ERROR", "Session invalid", {
          reason: "session_invalid",
          fields: { token: ["This selfie link has expired."] },
        });
      }
      throw error;
    }

    try {
      await prisma.user.updateMany({
        where: { id: session.userId },
        data: {
          selfieStatus: "pending",
          selfieUrl: storagePath,
          selfieUploadedAt: now,
          selfieLastCheckedAt: null,
          selfieReviewReason: null,
        },
      });
    } catch (error: any) {
      const code = error?.code;
      if (code === "P2021" || code === "P2022") {
        console.warn("[identity] selfie user update skipped (schema mismatch)", {
          userId: session.userId,
          code,
        });
      } else {
        console.error("[identity] selfie user update error:", error?.message || error);
        throw error;
      }
    }
    console.info("[identity] selfie uploaded", { userId: session.userId, token, selfieUrl: storagePath });

    let ageGate = await getSelfieAgeGateState(session.userId);
    if (selfieAgeGateEnabled()) {
      const ageGateResult = await evaluateSelfieAgeGate({ image: file.buffer });
      ageGate = await recordSelfieAgeGateResult(session.userId, ageGateResult);
    }

    if (SELFIE_AUTO_REVIEW_ENABLED) {
      enqueueSelfieAutoReview({
        userId: session.userId,
        selfieKey: storagePath,
        requestId: (req as any).requestId,
      });
    }

    res.json({ ok: true, status: "pending", ageGate });
  }),
);

router.get("/status", asyncHandler(async (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
  }
  let user: {
    phoneVerified: boolean | null;
    phoneVerifiedAt: Date | null;
    selfieStatus?: string | null;
    selfieReviewReason?: string | null;
  } | null = null;
  try {
    user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        phoneVerified: true,
        phoneVerifiedAt: true,
        selfieStatus: true,
        selfieReviewReason: true,
      },
    });
  } catch (error: unknown) {
    if ((error as { code?: string })?.code === "P2022") {
      try {
        user = await prisma.user.findUnique({
          where: { id: userId },
          select: {
            phoneVerified: true,
            phoneVerifiedAt: true,
            selfieStatus: true,
          },
        });
      } catch (fallbackError: unknown) {
        if ((fallbackError as { code?: string })?.code !== "P2022") {
          throw fallbackError;
        }
      }
    } else {
      throw error;
    }
  }
  if (!user) {
    try {
      user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          phoneVerified: true,
          phoneVerifiedAt: true,
        },
      });
    } catch (error: unknown) {
      if ((error as { code?: string })?.code !== "P2022") {
        throw error;
      }
    }
  }
  if (!user) {
    throw new AppError(404, "NOT_FOUND", "User not found", { reason: "user_not_found" });
  }
  let selfieStatus = user.selfieStatus ?? null;
  const selfieReviewReason = user.selfieReviewReason ?? null;
  if (!selfieStatus || selfieStatus === "none" || selfieStatus === "NONE") {
    try {
      const latestSession = await prisma.selfieVerificationSession.findFirst({
        where: { userId },
        orderBy: { createdAt: "desc" },
        select: { status: true, completedAt: true, expiresAt: true },
      });
      if (latestSession) {
        if (latestSession.status === "completed") {
          selfieStatus = "pending";
        } else if (latestSession.status === "active" && latestSession.expiresAt > new Date()) {
          selfieStatus = "uploading";
        }
      }
    } catch (error: any) {
      if (error?.code !== "P2021" && error?.code !== "P2022") {
        console.warn("[identity] selfie session lookup failed", error?.message || error);
      }
    }
  }
  const ageGate = await getSelfieAgeGateState(userId);
  res.json({
    ok: true,
    phoneVerified: user.phoneVerified ?? false,
    phoneVerifiedAt: user.phoneVerifiedAt ?? null,
    selfieStatus,
    selfieReviewReason,
    ageGate,
  });
}));

router.get("/admin/selfies/pending", requireAdmin, asyncHandler(async (_req, res) => {
  const users = await prisma.user.findMany({
    where: { selfieStatus: { in: ["pending", "needs_manual_review", "PENDING", "NEEDS_MANUAL_REVIEW"] } },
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
}));

router.post("/admin/selfies/:userId/approve", requireAdmin, asyncHandler(async (req, res) => {
  const userId = req.params.userId;
  const updated = await prisma.$transaction(async (tx) => {
    const previous = await tx.user.findUnique({
      where: { id: userId },
      select: { selfieStatus: true, phoneVerified: true },
    });

    const next = await tx.user.update({
      where: { id: userId },
      data: {
        selfieStatus: "approved",
        selfieReviewReason: "manual_approved",
        selfieLastCheckedAt: new Date(),
      },
      select: { selfieStatus: true, launchRiskFlags: true, phoneVerified: true },
    });

    if (previous && previous.selfieStatus !== next.selfieStatus) {
      await emitUserVerificationUpdated(tx, {
        userId,
        phoneVerified: next.phoneVerified,
        selfieStatus: next.selfieStatus ?? null,
        previous: {
          phoneVerified: previous.phoneVerified,
          selfieStatus: previous.selfieStatus ?? null,
        },
        source: "selfie_admin",
      });
    }

    return next;
  });
  console.info("[identity] selfie approved (admin)", { userId, actor: (req as any).adminUser });
  const riskFlags = normalizeRiskFlags(updated.launchRiskFlags);
  const riskScore = scoreLaunchRisk(riskFlags);
  if (requiresStepUp(riskFlags, riskScore)) {
    console.info("[launch] step-up completed", {
      requestId: (req as any).requestId ?? null,
      userId,
      riskFlags,
      riskScore,
      vpnLikely: isVpnLikely(riskFlags),
    });
  }
  await maybeHandleAcceptedUser(userId);
  res.json({ ok: true });
}));

router.post("/admin/selfies/:userId/reject", requireAdmin, asyncHandler(async (req, res) => {
  const userId = req.params.userId;
  const reason = req.body?.reason ?? "manual_rejected";
  await prisma.$transaction(async (tx) => {
    const previous = await tx.user.findUnique({
      where: { id: userId },
      select: { selfieStatus: true, phoneVerified: true },
    });

    const next = await tx.user.update({
      where: { id: userId },
      data: {
        selfieStatus: "rejected",
        selfieReviewReason: reason,
        selfieLastCheckedAt: new Date(),
      },
      select: { selfieStatus: true, phoneVerified: true },
    });

    if (previous && previous.selfieStatus !== next.selfieStatus) {
      await emitUserVerificationUpdated(tx, {
        userId,
        phoneVerified: next.phoneVerified,
        selfieStatus: next.selfieStatus ?? null,
        previous: {
          phoneVerified: previous.phoneVerified,
          selfieStatus: previous.selfieStatus ?? null,
        },
        source: "selfie_admin",
      });
    }
  });
  console.info("[identity] selfie rejected (admin)", { userId, actor: (req as any).adminUser, reason });
  res.json({ ok: true });
}));

export { router };
export { publicRouter };
