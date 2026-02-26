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
import { getIdAgeCheckState, idAgeCheckFallbackEnabled } from "../services/idAgeCheck";
import { getIdAgeCheckProvider } from "../services/idAgeCheckProvider";
import { isPhoneVerified, resolvePhoneVerifiedAt } from "../services/phoneVerificationState";
import { deleteVerificationMedia, uploadIdAgeCheckMedia } from "../services/verificationMediaStorage";
import {
  evaluateSelfieAgeGate,
  getSelfieAgeGateState,
  recordSelfieAgeGateResult,
  selfieAgeGateEnabled,
} from "../services/selfieAgeGate";
import {
  createFaceCheckAttempt,
  faceCheckEnabled,
  getFaceCheckState,
  saveFaceCheckStepKey,
} from "../services/faceCheck";
import { enqueueFaceCheckAttempt } from "../services/faceCheckQueue";
import { uploadFaceCheckMedia } from "../services/trustMediaStorage";

const router = Router();
const publicRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const selfieUpload = upload.single("file");
const idAgeCheckUpload = upload.fields([
  { name: "idFront", maxCount: 1 },
  { name: "idBack", maxCount: 1 },
  { name: "selfie", maxCount: 1 },
]);
const faceCheckUpload = upload.single("file");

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

const handleIdAgeCheckUpload = (req: any, res: any, next: any) => {
  idAgeCheckUpload(req, res, (err: unknown) => {
    if (!err) {
      return next();
    }
    if (err instanceof multer.MulterError) {
      const isTooLarge = err.code === "LIMIT_FILE_SIZE";
      return next(
        new AppError(
          413,
          "PAYLOAD_TOO_LARGE",
          isTooLarge ? "Verification image is too large. Please retake the photo." : "Could not upload verification images.",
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

const handleFaceCheckUpload = (req: any, res: any, next: any) => {
  faceCheckUpload(req, res, (err: unknown) => {
    if (!err) {
      return next();
    }
    if (err instanceof multer.MulterError) {
      const isTooLarge = err.code === "LIMIT_FILE_SIZE";
      return next(
        new AppError(
          413,
          "PAYLOAD_TOO_LARGE",
          isTooLarge ? "Face Check image is too large. Please retake the photo." : "Could not upload that image.",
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

function buildCaptureUrl(req: Request, pathName: "/verify/selfie" | "/verify/id-age-check", token: string): string {
  const captureBase = pickSelfieCaptureBase(req).replace(/\/+$/, "");
  const encodedToken = encodeURIComponent(token);
  if (captureBase.endsWith(pathName)) {
    return `${captureBase}?token=${encodedToken}`;
  }
  return `${captureBase}${pathName}?token=${encodedToken}`;
}

async function createIdAgeCheckSession(userId: string, req: Request): Promise<{ token: string; captureUrl: string }> {
  const token = randomBytes(12).toString("hex");
  const expiresAt = new Date(Date.now() + 20 * 60 * 1000);
  try {
    await prisma.idAgeCheckSession.create({
      data: {
        userId,
        token,
        status: "active",
        expiresAt,
      },
    });
  } catch (error) {
    if (isMissingIdAgeCheckSessionTableError(error)) {
      throw new AppError(
        503,
        "ID_AGE_CHECK_UNAVAILABLE",
        "ID age check is temporarily unavailable. Please try again later.",
        { reason: "id_age_check_session_unavailable", retryable: true },
      );
    }
    throw error;
  }

  return {
    token,
    captureUrl: buildCaptureUrl(req, "/verify/id-age-check", token),
  };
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

const idAgeCheckSessionSchema = z
  .object({
    userId: z.string().optional(),
  })
  .strict();

const idAgeCheckSessionParamSchema = z
  .object({
    token: z.string().trim().min(1),
  })
  .strict();

const idAgeCheckUploadSchema = z
  .object({
    token: z.string().trim().min(1),
    promptResponses: z
      .string()
      .trim()
      .max(1000)
      .optional(),
  })
  .strict();

const faceCheckAttemptParamSchema = z
  .object({
    attemptId: z.string().uuid(),
  })
  .strict();

const faceCheckUploadBodySchema = z
  .object({
    step: z.enum(["front", "left", "right", "smile"]),
  })
  .strict();

function isMissingIdAgeCheckSessionTableError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const candidate = error as { code?: unknown; message?: unknown; meta?: Record<string, unknown> };
  const code = typeof candidate.code === "string" ? candidate.code : "";
  const table = typeof candidate.meta?.table === "string" ? candidate.meta.table.toLowerCase() : "";
  const message = typeof candidate.message === "string" ? candidate.message.toLowerCase() : "";
  if (code === "P2021" && table.includes("id_age_check_sessions")) {
    return true;
  }
  return message.includes("id_age_check_sessions") && (message.includes("does not exist") || message.includes("not found"));
}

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
  const captureUrl = buildCaptureUrl(req, "/verify/selfie", token);
  res.json({ ok: true, token, captureUrl });
}));

router.post("/facecheck/attempt", asyncHandler(async (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
  }
  if (!faceCheckEnabled()) {
    throw new AppError(503, "FACECHECK_UNAVAILABLE", "Face Check is not enabled.", {
      reason: "facecheck_disabled",
      retryable: false,
    });
  }

  let attempt;
  try {
    attempt = await createFaceCheckAttempt(userId);
  } catch (error: any) {
    if (error?.message === "facecheck_attempt_limit") {
      throw new AppError(429, "RATE_LIMITED", "You’ve reached the Face Check retry limit for today.", {
        reason: "facecheck_attempt_limit",
      });
    }
    throw error;
  }

  const uploadPathBase = "/api/identity/facecheck/attempt";
  const uploadUrls = Object.fromEntries(
    [...attempt.requiredSteps, ...attempt.optionalSteps].map((step) => [
      step,
      `${uploadPathBase}/${attempt.attemptId}/upload?step=${encodeURIComponent(step)}`,
    ]),
  ) as Record<string, string>;

  res.status(201).json({
    ok: true,
    attemptId: attempt.attemptId,
    requiredSteps: attempt.requiredSteps,
    optionalSteps: attempt.optionalSteps,
    uploadUrls,
  });
}));

router.post(
  "/facecheck/attempt/:attemptId/upload",
  validateParams(faceCheckAttemptParamSchema),
  handleFaceCheckUpload,
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
    }

    const parsedBody = faceCheckUploadBodySchema.safeParse({
      step: req.query?.step ?? req.body?.step,
    });
    if (!parsedBody.success) {
      throw new AppError(400, "VALIDATION_ERROR", "Step is required.", {
        reason: "step_required",
        fields: { step: ["Choose front, left, right, or smile."] },
      });
    }
    const file = req.file;
    if (!file) {
      throw new AppError(400, "VALIDATION_ERROR", "Upload an image for this step.", {
        reason: "file_required",
        fields: { file: ["Upload an image for this step."] },
      });
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)) {
      throw new AppError(400, "VALIDATION_ERROR", "Upload a JPG, PNG, or WEBP image.", {
        reason: "unsupported_type",
        fields: { file: ["Upload a JPG, PNG, or WEBP image."] },
      });
    }

    const attemptId = (req.params as { attemptId: string }).attemptId;
    const attempt = await prisma.faceCheckAttempt.findUnique({
      where: { id: attemptId },
      select: { id: true, userId: true, status: true },
    });
    if (!attempt || attempt.userId !== userId) {
      throw new AppError(404, "NOT_FOUND", "Face Check attempt not found.", {
        reason: "facecheck_attempt_not_found",
      });
    }
    if (attempt.status === "passed") {
      throw new AppError(409, "CONFLICT", "This Face Check attempt is already complete.", {
        reason: "facecheck_already_complete",
      });
    }

    const step = parsedBody.data.step;
    let storageKey: string;
    try {
      storageKey = await uploadFaceCheckMedia(userId, attemptId, step, file);
    } catch (error: any) {
      throw new AppError(503, "UPSTREAM_UNAVAILABLE", "Could not upload Face Check image right now.", {
        reason: error?.message ?? "facecheck_upload_failed",
        retryable: true,
      });
    }
    await saveFaceCheckStepKey(attemptId, step, storageKey);

    res.json({
      ok: true,
      attemptId,
      step,
      uploaded: true,
    });
  }),
);

router.post(
  "/facecheck/attempt/:attemptId/submit",
  validateParams(faceCheckAttemptParamSchema),
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
    }

    const attemptId = (req.params as { attemptId: string }).attemptId;
    const attempt = await prisma.faceCheckAttempt.findUnique({
      where: { id: attemptId },
      select: { id: true, userId: true },
    });
    if (!attempt || attempt.userId !== userId) {
      throw new AppError(404, "NOT_FOUND", "Face Check attempt not found.", {
        reason: "facecheck_attempt_not_found",
      });
    }

    enqueueFaceCheckAttempt(attemptId);
    res.status(202).json({ ok: true, queued: true, attemptId });
  }),
);

router.get("/facecheck/status", asyncHandler(async (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
  }
  const state = await getFaceCheckState(userId);
  res.json({ ok: true, ...state });
}));

router.post("/id-age-check/session", validateBody(idAgeCheckSessionSchema), asyncHandler(async (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
  }
  if (!idAgeCheckFallbackEnabled()) {
    throw new AppError(503, "ID_AGE_CHECK_UNAVAILABLE", "ID age check is not configured.", {
      reason: "id_age_check_not_configured",
      retryable: false,
    });
  }

  const ageGateState = await getSelfieAgeGateState(userId);
  if (!ageGateState.enabled) {
    throw new AppError(403, "FORBIDDEN", "Selfie safety check is required first.", {
      reason: "selfie_age_gate_not_enabled",
    });
  }
  if (!ageGateState.requiresIdAgeCheck) {
    throw new AppError(403, "FORBIDDEN", "ID age check is not required for this account.", {
      reason: "id_age_check_not_required",
    });
  }

  const idAgeCheckState = await getIdAgeCheckState({ userId, required: true });
  if (idAgeCheckState.status === "passed") {
    return res.json({
      ok: true,
      alreadyVerified: true,
      idAgeCheck: idAgeCheckState,
    });
  }

  const session = await createIdAgeCheckSession(userId, req);
  res.json({
    ok: true,
    token: session.token,
    captureUrl: session.captureUrl,
  });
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

publicRouter.get("/id-age-check/session/:token", validateParams(idAgeCheckSessionParamSchema), asyncHandler(async (req, res) => {
  if (!idAgeCheckFallbackEnabled()) {
    throw new AppError(503, "ID_AGE_CHECK_UNAVAILABLE", "ID age check is not configured.", {
      reason: "id_age_check_not_configured",
      retryable: false,
    });
  }

  const token = (req.params as { token: string }).token;
  let session: any = null;
  try {
    session = await prisma.idAgeCheckSession.findUnique({ where: { token } });
  } catch (error) {
    if (isMissingIdAgeCheckSessionTableError(error)) {
      throw new AppError(
        503,
        "ID_AGE_CHECK_UNAVAILABLE",
        "ID age check is temporarily unavailable. Please try again later.",
        { reason: "id_age_check_session_unavailable", retryable: true },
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
    const idAgeCheck = await getIdAgeCheckState({
      userId: session.userId,
      required: Boolean(ageGate.requiresIdAgeCheck),
    });

    let idAgeCheckSession: { token: string; captureUrl: string } | null = null;
    if (idAgeCheckFallbackEnabled() && ageGate.requiresIdAgeCheck && idAgeCheck.status !== "passed") {
      try {
        idAgeCheckSession = await createIdAgeCheckSession(session.userId, req);
      } catch (error) {
        if (!(error instanceof AppError)) {
          throw error;
        }
        if (error.code !== "ID_AGE_CHECK_UNAVAILABLE") {
          throw error;
        }
      }
    }

    if (SELFIE_AUTO_REVIEW_ENABLED) {
      enqueueSelfieAutoReview({
        userId: session.userId,
        selfieKey: storagePath,
        requestId: (req as any).requestId,
      });
    }

    res.json({
      ok: true,
      status: "pending",
      ageGate,
      idAgeCheck,
      idAgeCheckFallback: idAgeCheckSession
        ? {
            required: true,
            token: idAgeCheckSession.token,
            captureUrl: idAgeCheckSession.captureUrl,
          }
        : {
            required: Boolean(ageGate.requiresIdAgeCheck),
          },
    });
  }),
);

publicRouter.post(
  "/id-age-check/upload",
  handleIdAgeCheckUpload,
  asyncHandler(async (req, res) => {
    if (!idAgeCheckFallbackEnabled()) {
      throw new AppError(503, "ID_AGE_CHECK_UNAVAILABLE", "ID age check is not configured.", {
        reason: "id_age_check_not_configured",
        retryable: false,
      });
    }

    const parsedBody = idAgeCheckUploadSchema.safeParse({
      token: req.body?.token,
      promptResponses: req.body?.promptResponses,
    });
    if (!parsedBody.success) {
      throw new AppError(400, "VALIDATION_ERROR", "Session token required", {
        reason: "token_required",
        fields: { token: ["Provide a valid ID check session token."] },
      });
    }
    const { token, promptResponses } = parsedBody.data;

    let session: any = null;
    try {
      session = await prisma.idAgeCheckSession.findUnique({ where: { token } });
    } catch (error) {
      if (isMissingIdAgeCheckSessionTableError(error)) {
        throw new AppError(
          503,
          "ID_AGE_CHECK_UNAVAILABLE",
          "ID age check is temporarily unavailable. Please try again later.",
          { reason: "id_age_check_session_unavailable", retryable: true },
        );
      }
      throw error;
    }
    const sessionStatus = session?.status ?? "active";
    if (!session || sessionStatus !== "active" || session.expiresAt < new Date()) {
      throw new AppError(400, "VALIDATION_ERROR", "Session invalid", {
        reason: "session_invalid",
        fields: { token: ["This ID check link has expired."] },
      });
    }

    const files = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
    const idFront = files.idFront?.[0] ?? null;
    const idBack = files.idBack?.[0] ?? null;
    const selfie = files.selfie?.[0] ?? null;
    if (!idFront) {
      throw new AppError(400, "VALIDATION_ERROR", "ID front image required", {
        reason: "id_front_required",
        fields: { idFront: ["Upload your ID front image to continue."] },
      });
    }
    if (!selfie) {
      throw new AppError(400, "VALIDATION_ERROR", "Selfie image required", {
        reason: "selfie_required",
        fields: { selfie: ["Upload a selfie image to continue."] },
      });
    }

    const allowedMimeTypes = new Set(["image/jpeg", "image/png"]);
    for (const entry of [idFront, idBack, selfie]) {
      if (!entry) continue;
      if (!allowedMimeTypes.has(entry.mimetype)) {
        throw new AppError(400, "VALIDATION_ERROR", "Unsupported file type", {
          reason: "unsupported_type",
          fields: { file: ["Upload a JPEG or PNG image."] },
        });
      }
    }

    const uploadedKeys: string[] = [];
    try {
      const idFrontKey = await uploadIdAgeCheckMedia(session.userId, "id_front", idFront);
      uploadedKeys.push(idFrontKey);
      const idBackKey = idBack ? await uploadIdAgeCheckMedia(session.userId, "id_back", idBack) : null;
      if (idBackKey) {
        uploadedKeys.push(idBackKey);
      }
      const selfieKey = await uploadIdAgeCheckMedia(session.userId, "selfie", selfie);
      uploadedKeys.push(selfieKey);

      const provider = getIdAgeCheckProvider();
      const result = await provider.verify({
        idFrontImage: idFront.buffer,
        idBackImage: idBack?.buffer ?? null,
        selfieImage: selfie.buffer,
        promptResponses: promptResponses
          ? promptResponses
              .split(",")
              .map((value) => value.trim())
              .filter((value) => value.length > 0)
          : [],
      });

      let cleanupFailed = false;
      await Promise.all(
        uploadedKeys.map(async (key) => {
          try {
            await deleteVerificationMedia(key);
          } catch (error) {
            cleanupFailed = true;
            console.warn("[identity] id age check media cleanup failed", {
              userId: session.userId,
              key,
              error: (error as any)?.message ?? String(error),
            });
          }
        }),
      );
      uploadedKeys.splice(0, uploadedKeys.length);

      const completedAt = new Date();
      const reasonCodes = cleanupFailed ? [...result.reasonCodes, "media_cleanup_failed"] : result.reasonCodes;
      try {
        await prisma.idAgeCheckSession.update({
          where: { token },
          data: {
            status: "completed",
            completedAt,
            providerCheckId: result.providerCheckId,
            ageVerified: result.ageVerified,
            faceMatch: result.faceMatch,
            reasonCodes: reasonCodes as any,
            mediaDeletedAt: cleanupFailed ? null : completedAt,
          },
        });
      } catch (error) {
        if (!isMissingIdAgeCheckSessionTableError(error)) {
          throw error;
        }
      }

      return res.json({
        ok: true,
        result: {
          ageVerified: result.ageVerified,
          faceMatch: result.faceMatch,
          reasonCodes,
          checkedAt: completedAt.toISOString(),
        },
      });
    } finally {
      // Best-effort cleanup for any uploaded files that survived early failure paths.
      await Promise.all(
        uploadedKeys.map(async (key) => {
          try {
            await deleteVerificationMedia(key);
          } catch {
            // no-op
          }
        }),
      );
    }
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
    phoneVerification?: {
      status: string;
      verifiedAt: Date | null;
    } | null;
    selfieStatus?: string | null;
    selfieReviewReason?: string | null;
  } | null = null;
  try {
    user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        phoneVerified: true,
        phoneVerifiedAt: true,
        phoneVerification: {
          select: {
            status: true,
            verifiedAt: true,
          },
        },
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
            phoneVerification: {
              select: {
                status: true,
                verifiedAt: true,
              },
            },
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
          phoneVerification: {
            select: {
              status: true,
              verifiedAt: true,
            },
          },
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
  const idAgeCheck = await getIdAgeCheckState({
    userId,
    required: Boolean(ageGate.requiresIdAgeCheck),
  });
  const faceCheck = await getFaceCheckState(userId);
  const phoneVerified = isPhoneVerified({
    phoneVerified: user.phoneVerified,
    phoneVerifiedAt: user.phoneVerifiedAt,
    phoneVerification: user.phoneVerification ?? null,
  });
  const phoneVerifiedAt = resolvePhoneVerifiedAt({
    phoneVerifiedAt: user.phoneVerifiedAt,
    phoneVerification: user.phoneVerification ?? null,
  });
  res.json({
    ok: true,
    phoneVerified,
    phoneVerifiedAt,
    selfieStatus,
    selfieReviewReason,
    ageGate,
    idAgeCheck,
    faceCheck,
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
