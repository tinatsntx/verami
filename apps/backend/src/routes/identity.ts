import { Router, type Request } from "express";
import { z } from "zod";
import multer from "multer";
import { createHash, randomBytes } from "crypto";
import sharp from "sharp";

import { prisma } from "../db/prisma";
import { AppError, asyncHandler } from "../middleware/errors";
import { validateBody, validateParams } from "../middleware/validate";
import { requireAdmin } from "../middleware/adminAuth";
import { normalizePhoneNumber } from "../services/twilioVerify.js";
import { uploadSelfie } from "../services/selfieStorage.js";
import { enqueueSelfieAutoReview } from "../services/selfieAutoReview.js";
import { emitUserVerificationUpdated } from "../services/domainEvents";
import { isVpnLikely, normalizeRiskFlags, requiresStepUp, scoreLaunchRisk } from "../services/launchRisk";
import { maybeHandleAcceptedUser } from "../services/referralProgram";
import { getIdAgeCheckState, idAgeCheckFallbackEnabled } from "../services/idAgeCheck";
import { getIdAgeCheckProvider } from "../services/idAgeCheckProvider";
import { isPhoneVerified, resolvePhoneVerifiedAt } from "../services/phoneVerificationState";
import { deleteVerificationMedia, uploadIdAgeCheckMedia } from "../services/verificationMediaStorage";
import { verifyTurnstileToken } from "../services/turnstile";
import {
  evaluateSelfieAgeGate,
  getSelfieAgeGateState,
  recordSelfieAgeGateResult,
  selfieAgeGateEnabled,
} from "../services/selfieAgeGate";
import {
  clearFaceCheckStepKey,
  createFaceCheckAttempt,
  faceCheckEnabled,
  getFaceCheckState,
  saveFaceCheckStepKey,
  validateFaceCheckStepUpload,
} from "../services/faceCheck";
import {
  addChemistryPhotoFromScanSession,
  chemistryEnabled,
  completeChemistryScanSession,
  getChemistryScanSession,
  type ChemistrySessionCreateInput,
  updateChemistryScanSessionSelection,
} from "../services/chemistry";
import { enqueueChemistryProcessing } from "../services/chemistryQueue";
import { enqueueFaceCheckAttempt } from "../services/faceCheckQueue";
import {
  PROFILE_PHOTO_KEY_PREFIX,
  PROFILE_PHOTO_LOCAL_PUBLIC_PREFIX,
  normalizeProfilePhotoStorageKey,
  resolveProfilePhotoDisplayUrl,
} from "../services/profilePhotoStorage";
import {
  createFaceCheckMediaKey,
  deleteTrustMedia,
  uploadFaceCheckMediaAtKey,
} from "../services/trustMediaStorage";
import {
  checkPhoneVerification,
  startPhoneVerification,
} from "../services/phoneVerificationService";
import {
  consumePhoneCheckRateLimit,
  consumePhoneStartRateLimit,
} from "../services/phoneVerificationGuard";
import { getBaselineSelfieIntakePolicy } from "../services/trustRegistry";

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
const chemistryScanUpload = upload.single("file");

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

const handleChemistryScanUpload = (req: any, res: any, next: any) => {
  chemistryScanUpload(req, res, (err: unknown) => {
    if (!err) {
      return next();
    }
    if (err instanceof multer.MulterError) {
      const isTooLarge = err.code === "LIMIT_FILE_SIZE";
      return next(
        new AppError(
          413,
          "PAYLOAD_TOO_LARGE",
          isTooLarge ? "Chemistry image is too large. Please try another photo." : "Could not upload that image.",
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

const HEIC_MIME_TYPES = new Set(["image/heic", "image/heif"]);

function normalizeUploadedMimeType(file: Express.Multer.File): string {
  const rawMime = typeof file.mimetype === "string" ? file.mimetype.trim().toLowerCase() : "";
  if (rawMime.length) {
    return rawMime;
  }
  const fileName = typeof file.originalname === "string" ? file.originalname.toLowerCase() : "";
  if (fileName.endsWith(".heic")) {
    return "image/heic";
  }
  if (fileName.endsWith(".heif")) {
    return "image/heif";
  }
  if (fileName.endsWith(".jpg") || fileName.endsWith(".jpeg")) {
    return "image/jpeg";
  }
  if (fileName.endsWith(".png")) {
    return "image/png";
  }
  if (fileName.endsWith(".webp")) {
    return "image/webp";
  }
  return "";
}

async function normalizeChemistryUploadFile(file: Express.Multer.File): Promise<Express.Multer.File> {
  const mimeType = normalizeUploadedMimeType(file);
  if (!HEIC_MIME_TYPES.has(mimeType)) {
    return file;
  }
  try {
    const convertedBuffer = await sharp(file.buffer, { failOn: 'warning' }).jpeg({ quality: 86 }).toBuffer();
    const originalName = file.originalname ?? "chemistry-upload.heic";
    const safeName = originalName.replace(/\.[^.]+$/, "") || "chemistry-upload";
    return {
      ...file,
      buffer: convertedBuffer,
      size: convertedBuffer.length,
      mimetype: "image/jpeg",
      originalname: `${safeName}.jpg`,
    };
  } catch (error) {
    throw new AppError(400, "VALIDATION_ERROR", "This photo format isn’t supported. Choose JPG, PNG, or WEBP.", {
      reason: "invalid_photo_type",
      fields: { file: ["Choose JPG, PNG, or WEBP photos."] },
    });
  }
}

function resolveRequestOrigin(req: Request): string | null {
  const forwardedHost = req.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || req.get("host")?.trim();
  if (!host) {
    return null;
  }
  const forwardedProto = req.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const protocol = forwardedProto || req.protocol || "https";
  return `${protocol}://${host}`;
}

function normalizeProfilePhotoPath(key: string): string {
  const relative = key
    .replace(PROFILE_PHOTO_KEY_PREFIX, "")
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `${PROFILE_PHOTO_LOCAL_PUBLIC_PREFIX}/${relative}`;
}

function ensureRenderablePhotoUrl(value: string, requestOrigin: string | null): string {
  const trimmed = value.trim();
  if (!trimmed.length) {
    return trimmed;
  }
  if (/^(https?:|data:|blob:)/i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith("//")) {
    return `https:${trimmed}`;
  }

  let pathValue = trimmed.startsWith("/") ? trimmed : null;
  const key = normalizeProfilePhotoStorageKey(trimmed);
  if (key) {
    pathValue = normalizeProfilePhotoPath(key);
  }

  if (pathValue?.startsWith("/") && requestOrigin) {
    return `${requestOrigin}${pathValue}`;
  }
  return pathValue ?? trimmed;
}

async function resolveChemistryPhotoOptionsForResponse(
  photos: Array<{ id: string; sourceValue: string }>,
  requestOrigin: string | null,
): Promise<Array<{ id: string; url: string }>> {
  const resolved = await Promise.all(
    photos.map(async (photo) => {
      try {
        const displayUrl = await resolveProfilePhotoDisplayUrl(photo.sourceValue);
        if (!displayUrl || !displayUrl.trim().length) {
          return null;
        }
        return {
          id: photo.id,
          url: ensureRenderablePhotoUrl(displayUrl, requestOrigin),
        };
      } catch {
        return null;
      }
    }),
  );

  return resolved.filter((photo): photo is { id: string; url: string } => Boolean(photo));
}

async function buildChemistryScanSessionResponse(
  req: Request,
  session: Awaited<ReturnType<typeof getChemistryScanSession>>,
): Promise<{
  ok: true;
  status: string;
  expiresAt: string;
  uploadedCount: number;
  selectedPhotoCount: number;
  selectedPhotoIds: string[];
  bodyConsentAt: string | null;
  availablePhotos: Array<{ id: string; url: string }>;
  modules: {
    visualAttraction: boolean;
    styleTrendFit: boolean;
    premiumPolishCues: boolean;
    bodyPresentation: boolean;
  } | null;
  version: "v2" | null;
}> {
  const requestOrigin = resolveRequestOrigin(req);
  const availablePhotos = await resolveChemistryPhotoOptionsForResponse(session.availablePhotos, requestOrigin);
  const availablePhotoIdSet = new Set(availablePhotos.map((photo) => photo.id));
  const selectedPhotoIds = session.selectedPhotoIds.filter((photoId) => availablePhotoIdSet.has(photoId));

  return {
    ok: true,
    status: session.status,
    expiresAt: session.expiresAt,
    uploadedCount: session.uploadedCount,
    selectedPhotoCount: selectedPhotoIds.length,
    selectedPhotoIds,
    bodyConsentAt: session.bodyConsentAt,
    availablePhotos,
    modules: session.modules,
    version: session.version,
  };
}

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
    step: z.enum(["front", "left", "right", "look_up", "look_down", "smile"]),
    nonce: z.string().trim().min(8).max(128),
  })
  .strict();

const chemistryScanSessionParamSchema = z
  .object({
    token: z.string().trim().min(8).max(128),
  })
  .strict();

const chemistryScanCompleteSchema = z
  .object({
    scannedAssets: z.coerce.number().int().min(0).max(500).optional(),
    uploadedAssets: z.coerce.number().int().min(0).max(300).optional(),
  })
  .strict();

function mapFaceCheckStepUploadError(error: unknown): Error {
  const reason = (error as { message?: string })?.message ?? "facecheck_upload_rejected";
  if (reason === "facecheck_attempt_not_found") {
    return new AppError(404, "NOT_FOUND", "Face Check attempt not found.", { reason });
  }
  if (reason === "facecheck_already_complete" || reason === "facecheck_step_already_uploaded") {
    return new AppError(409, "CONFLICT", "This face capture step was already submitted.", { reason });
  }
  if (reason === "facecheck_attempt_expired") {
    return new AppError(410, "GONE", "This Face Check session expired. Start a new check.", { reason });
  }
  if (reason === "facecheck_invalid_nonce" || reason === "facecheck_step_not_requested") {
    return new AppError(400, "VALIDATION_ERROR", "This capture does not match the active Face Check challenge.", {
      reason,
    });
  }
  if (reason === "facecheck_replay_detected") {
    return new AppError(409, "CONFLICT", "Duplicate capture detected. Please take a fresh photo.", {
      reason,
    });
  }
  return error instanceof Error ? error : new Error(reason);
}

const chemistryScanSelectionSchema = z
  .object({
    selectedPhotoIds: z.array(z.string().trim().min(1).max(128)).min(1).max(12),
    modules: z
      .object({
        visualAttraction: z.boolean(),
        styleTrendFit: z.boolean(),
        premiumPolishCues: z.boolean(),
        bodyPresentation: z.boolean(),
      })
      .strict(),
    bodyPresentationConfirmed: z.boolean().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!Object.values(value.modules).some(Boolean)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["modules"],
        message: "Choose at least one Chemistry module.",
      });
    }
    if (value.modules.bodyPresentation && value.bodyPresentationConfirmed !== true) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["bodyPresentationConfirmed"],
        message: "Body presentation requires separate consent.",
      });
    }
  });

type FaceCheckAttemptIpLimiterState = {
  startedAt: number;
  count: number;
};

const faceCheckAttemptIpLimiter = new Map<string, FaceCheckAttemptIpLimiterState>();

function parseFaceCheckAttemptIpLimit(): { max: number; windowMs: number } {
  const max = Number.parseInt(process.env.FACE_CHECK_MAX_ATTEMPTS_PER_IP_PER_DAY ?? "24", 10);
  const windowHours = Number.parseInt(process.env.FACE_CHECK_IP_WINDOW_HOURS ?? "6", 10);
  return {
    max: Number.isFinite(max) && max > 0 ? max : 24,
    windowMs: (Number.isFinite(windowHours) && windowHours > 0 ? windowHours : 6) * 60 * 60 * 1000,
  };
}

function enforceFaceCheckAttemptIpLimit(req: Request): void {
  const ip =
    req.ip?.trim() ||
    req.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown";
  const limit = parseFaceCheckAttemptIpLimit();
  const now = Date.now();
  const previous = faceCheckAttemptIpLimiter.get(ip);
  if (!previous || now - previous.startedAt >= limit.windowMs) {
    faceCheckAttemptIpLimiter.set(ip, { startedAt: now, count: 1 });
    return;
  }
  if (previous.count >= limit.max) {
    throw new AppError(429, "RATE_LIMITED", "Face Check attempts are temporarily rate-limited for this network.", {
      reason: "facecheck_ip_rate_limit",
    });
  }
  previous.count += 1;
  faceCheckAttemptIpLimiter.set(ip, previous);
}

function faceCheckStepInstruction(step: string): string {
  switch (step) {
    case "front":
      return "Look straight into the camera.";
    case "left":
      return "Turn your head slightly left.";
    case "right":
      return "Turn your head slightly right.";
    case "look_up":
      return "Tilt your chin up slightly.";
    case "look_down":
      return "Tilt your chin down slightly.";
    case "smile":
      return "Give a natural smile.";
    default:
      return "Center your face in frame.";
  }
}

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

function isChemistrySchemaError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const candidate = error as { code?: unknown; message?: unknown; meta?: Record<string, unknown> };
  const code = typeof candidate.code === "string" ? candidate.code : "";
  const table = typeof candidate.meta?.table === "string" ? candidate.meta.table.toLowerCase() : "";
  const column = typeof candidate.meta?.column === "string" ? candidate.meta.column.toLowerCase() : "";
  const message = typeof candidate.message === "string" ? candidate.message.toLowerCase() : "";

  if (code === "P2021" && (table.includes("chemistry_") || table.includes("users"))) {
    return true;
  }
  if (code === "P2022" && (column.includes("chemistry_") || message.includes("chemistry_"))) {
    return true;
  }
  return message.includes("chemistry_") && (message.includes("does not exist") || message.includes("not found"));
}

function isChemistryStorageError(reason: string): boolean {
  const normalized = reason.toLowerCase();
  return (
    normalized.includes("s3") ||
    normalized.includes("storage") ||
    normalized.includes("trust_media") ||
    normalized.includes("bucket") ||
    normalized.includes("accessdenied") ||
    normalized.includes("nosuchbucket")
  );
}

const TURNSTILE_ERROR_MESSAGE = "Complete the security check and try again.";

function readTurnstileToken(req: Request): string | null {
  const headerToken = req.get("x-turnstile-token");
  if (typeof headerToken === "string" && headerToken.trim().length > 0) {
    return headerToken.trim();
  }
  const bodyToken = (req.body as { turnstileToken?: unknown } | undefined)?.turnstileToken;
  if (typeof bodyToken === "string" && bodyToken.trim().length > 0) {
    return bodyToken.trim();
  }
  return null;
}

function buildPhoneAlreadyInUseError(): AppError {
  const message = "That phone number is already in use.";
  return new AppError(400, "VALIDATION_ERROR", message, {
    reason: "phone_already_in_use",
    fields: { phoneNumber: [message] },
  });
}

function isPhoneUniqueConstraintError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const record = error as { code?: unknown; meta?: { target?: unknown } };
  if (record.code === "P2002") {
    return true;
  }
  return Array.isArray(record.meta?.target) && record.meta.target.includes("phone");
}

function readPhoneDeviceId(req: Request): string {
  const candidates = [
    req.get("x-device-id"),
    req.get("x-client-fingerprint"),
    req.get("x-client-id"),
    req.get("user-agent"),
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim().length > 0) {
      return candidate.trim().slice(0, 160);
    }
  }
  return "unknown-device";
}

function resolvePhoneServiceErrorCode(error: unknown): string {
  if (isPhoneUniqueConstraintError(error)) {
    return "phone_already_in_use";
  }
  if (!error || typeof error !== "object") {
    return "phone_verification_failed";
  }
  const record = error as { code?: unknown; message?: unknown };
  if (typeof record.code === "string" && record.code.trim().length > 0) {
    return record.code.trim();
  }
  if (typeof record.message === "string" && record.message.trim().length > 0) {
    return record.message.trim();
  }
  return "phone_verification_failed";
}

function readPhoneRetryAfterSeconds(error: unknown): number | null {
  if (!error || typeof error !== "object") {
    return null;
  }
  const retryAfterSeconds = (error as { retryAfterSeconds?: unknown }).retryAfterSeconds;
  if (typeof retryAfterSeconds !== "number" || !Number.isFinite(retryAfterSeconds) || retryAfterSeconds <= 0) {
    return null;
  }
  return Math.ceil(retryAfterSeconds);
}

function mapIdentityPhoneError(error: unknown): AppError {
  const code = resolvePhoneServiceErrorCode(error);

  if (code === "phone_already_in_use") {
    return buildPhoneAlreadyInUseError();
  }
  if (code === "invalid_phone" || code === "phone_not_mobile") {
    const message =
      code === "phone_not_mobile"
        ? "Use a mobile number for verification."
        : "Enter a valid phone number.";
    return new AppError(400, "VALIDATION_ERROR", "Invalid phone number", {
      reason: code,
      fields: { phoneNumber: [message] },
    });
  }
  if (code === "phone_verification_not_started" || code === "phone_mismatch") {
    const message =
      code === "phone_verification_not_started"
        ? "Start phone verification before checking a code."
        : "That phone number does not match the one being verified.";
    return new AppError(400, "VALIDATION_ERROR", message, {
      reason: code,
      fields: { phoneNumber: [message] },
    });
  }
  if (code === "verification_code_invalid") {
    return new AppError(400, "VALIDATION_ERROR", "Invalid verification code", {
      reason: "invalid_code",
      fields: { code: ["Enter the 6-digit code we sent you."] },
    });
  }
  if (
    code === "phone_send_cooldown" ||
    code === "phone_rate_limited" ||
    code === "verification_code_locked" ||
    code === "verification_attempts_exceeded"
  ) {
    const message =
      code === "phone_send_cooldown"
        ? "Please wait a bit before requesting another code."
        : code === "phone_rate_limited"
          ? "Too many verification attempts. Please try again soon."
          : "Too many incorrect codes. Please wait and try again.";
    return new AppError(429, "TOO_MANY_REQUESTS", message, {
      reason: code,
      retryAfterSeconds: readPhoneRetryAfterSeconds(error) ?? undefined,
    });
  }

  return new AppError(
    503,
    "UPSTREAM_UNAVAILABLE",
    "Phone verification is temporarily unavailable. Please try again.",
    {
      reason: code.startsWith("twilio") ? code : "phone_verification_failed",
      service: "twilio",
      retryable: true,
    },
  );
}

async function requireIdentityPhoneUser(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      email: true,
      phoneNumber: true,
      phoneVerified: true,
      selfieStatus: true,
    },
  });
  if (!user) {
    throw new AppError(404, "NOT_FOUND", "User not found", { reason: "user_not_found" });
  }
  return user;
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
  const user = await requireIdentityPhoneUser(userId);
  const rateLimit = consumePhoneStartRateLimit({
    ip: req.ip ?? "unknown",
    device: readPhoneDeviceId(req),
    email: user.email,
    phone: normalized,
  });
  if (rateLimit.violation) {
    throw new AppError(429, "TOO_MANY_REQUESTS", "Too many verification attempts. Please try again soon.", {
      reason: "phone_rate_limited",
      dimension: rateLimit.violation.dimension,
      retryAfterSeconds: rateLimit.violation.retryAfterSeconds,
    });
  }
  const turnstile = await verifyTurnstileToken(readTurnstileToken(req), req.ip ?? undefined);
  if (!turnstile.success) {
    throw new AppError(400, "VALIDATION_ERROR", TURNSTILE_ERROR_MESSAGE, {
      reason: turnstile.reason === "missing_token" ? "turnstile_required" : "turnstile_failed",
      fields: { turnstileToken: [TURNSTILE_ERROR_MESSAGE] },
      retryable: turnstile.reason === "service_unavailable",
    });
  }
  let startedPhone: string;
  try {
    const result = await startPhoneVerification({
      email: user.email,
      phone: normalized,
      country: "US",
    });
    startedPhone = result.phone;
  } catch (error) {
    throw mapIdentityPhoneError(error);
  }
  await prisma.user.update({
    where: { id: userId },
    data: {
      phoneNumber: startedPhone,
      phoneVerified: false,
      phoneVerifiedAt: null,
    },
  });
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
  const user = await requireIdentityPhoneUser(userId);
  const rateLimit = consumePhoneCheckRateLimit({
    ip: req.ip ?? "unknown",
    device: readPhoneDeviceId(req),
    email: user.email,
    phone: normalized,
  });
  if (rateLimit.violation) {
    throw new AppError(429, "TOO_MANY_REQUESTS", "Too many verification checks. Please try again soon.", {
      reason: "phone_rate_limited",
      dimension: rateLimit.violation.dimension,
      retryAfterSeconds: rateLimit.violation.retryAfterSeconds,
    });
  }
  if (!user.phoneNumber) {
    throw mapIdentityPhoneError(
      Object.assign(new Error("phone_verification_not_started"), {
        code: "phone_verification_not_started",
      }),
    );
  }
  if (user.phoneNumber !== normalized) {
    throw mapIdentityPhoneError(Object.assign(new Error("phone_mismatch"), { code: "phone_mismatch" }));
  }

  try {
    await checkPhoneVerification({
      email: user.email,
      phone: normalized,
      code,
      country: "US",
    });
  } catch (error) {
    throw mapIdentityPhoneError(error);
  }
  if (!user.phoneVerified) {
    await prisma.$transaction(async (tx) => {
      const next = await tx.user.findUnique({
        where: { id: userId },
        select: { phoneVerified: true, selfieStatus: true },
      });
      if (!next?.phoneVerified) {
        return;
      }
      await emitUserVerificationUpdated(tx, {
        userId,
        phoneVerified: true,
        selfieStatus: next.selfieStatus ?? null,
        previous: {
          phoneVerified: false,
          selfieStatus: user.selfieStatus ?? null,
        },
        source: "phone_check",
      });
    });
  }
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
  enforceFaceCheckAttemptIpLimit(req);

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
    attempt.challengeSteps.map((step) => [
      step,
      `${uploadPathBase}/${attempt.attemptId}/upload?step=${encodeURIComponent(step)}`,
    ]),
  ) as Record<string, string>;
  const steps = attempt.challengeSteps.map((step) => ({
    step,
    nonce: attempt.stepNonces[step],
    uploadUrl: uploadUrls[step],
    instruction: faceCheckStepInstruction(step),
  }));

  res.status(201).json({
    ok: true,
    attemptId: attempt.attemptId,
    requiredSteps: attempt.challengeSteps,
    optionalSteps: [],
    challengeSteps: attempt.challengeSteps,
    steps,
    expiresAt: attempt.expiresAt,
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
      nonce: req.query?.nonce ?? req.body?.nonce,
    });
    if (!parsedBody.success) {
      throw new AppError(400, "VALIDATION_ERROR", "Step is required.", {
        reason: "step_required",
        fields: {
          step: ["Choose the requested camera step."],
          nonce: ["Include the live capture nonce from this session."],
        },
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
    const step = parsedBody.data.step;
    const nonce = parsedBody.data.nonce;
    const contentHash = createHash("sha256").update(file.buffer).digest("hex");
    try {
      await validateFaceCheckStepUpload({ attemptId, userId, step, nonce, contentHash });
    } catch (error) {
      throw mapFaceCheckStepUploadError(error);
    }
    const storageKey = createFaceCheckMediaKey(userId, attemptId, step, file.mimetype);
    try {
      await saveFaceCheckStepKey({
        attemptId,
        userId,
        step,
        key: storageKey,
        nonce,
        capturedAt: new Date(),
        contentHash,
      });
    } catch (error) {
      throw mapFaceCheckStepUploadError(error);
    }
    try {
      await uploadFaceCheckMediaAtKey(storageKey, file);
    } catch (error: any) {
      let mediaRemoved = false;
      try {
        await deleteTrustMedia("facecheck", storageKey);
        mediaRemoved = true;
      } catch (cleanupError: any) {
        console.error("facecheck failed upload cleanup could not confirm media deletion", {
          attemptId,
          step,
          reason: cleanupError?.message ?? "facecheck_cleanup_failed",
        });
      }
      if (mediaRemoved) {
        try {
          const reservationCleared = await clearFaceCheckStepKey({ attemptId, userId, step, key: storageKey });
          if (!reservationCleared) {
            console.warn("facecheck failed upload reservation could not be cleared", { attemptId, step });
          }
        } catch (cleanupError: any) {
          console.error("facecheck failed upload reservation cleanup failed", {
            attemptId,
            step,
            reason: cleanupError?.message ?? "facecheck_reservation_cleanup_failed",
          });
        }
      }
      console.error("facecheck image upload failed", {
        attemptId,
        step,
        reason: error?.message ?? "facecheck_upload_failed",
      });
      throw new AppError(503, "UPSTREAM_UNAVAILABLE", "Could not upload Face Check image right now.", {
        reason: "facecheck_upload_failed",
        retryable: true,
      });
    }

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
      select: { id: true, userId: true, expiresAt: true },
    });
    if (!attempt || attempt.userId !== userId) {
      throw new AppError(404, "NOT_FOUND", "Face Check attempt not found.", {
        reason: "facecheck_attempt_not_found",
      });
    }
    if (attempt.expiresAt && attempt.expiresAt.getTime() < Date.now()) {
      throw new AppError(410, "GONE", "This Face Check session expired. Start a new check.", {
        reason: "facecheck_attempt_expired",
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

publicRouter.get(
  "/chemistry/session/:token",
  validateParams(chemistryScanSessionParamSchema),
  asyncHandler(async (req, res) => {
    if (!chemistryEnabled()) {
      throw new AppError(503, "CHEMISTRY_UNAVAILABLE", "Chemistry is not enabled right now.", {
        reason: "chemistry_disabled",
      });
    }
    const token = (req.params as { token: string }).token;
    try {
      const session = await getChemistryScanSession(token);
      res.json(await buildChemistryScanSessionResponse(req, session));
    } catch (error: any) {
      const reason = error?.message ?? "chemistry_scan_session_invalid";
      if (reason === "chemistry_scan_session_not_found" || reason === "chemistry_scan_session_closed") {
        throw new AppError(404, "NOT_FOUND", "Chemistry scan session not found.", { reason });
      }
      if (reason === "chemistry_scan_session_expired") {
        throw new AppError(410, "GONE", "Chemistry scan session expired. Start again from dashboard.", { reason });
      }
      if (isChemistrySchemaError(error)) {
        throw new AppError(503, "CHEMISTRY_UNAVAILABLE", "Chemistry is temporarily unavailable. Please try again later.", {
          reason: "chemistry_schema_unavailable",
          retryable: true,
        });
      }
      throw new AppError(503, "UPSTREAM_UNAVAILABLE", "Chemistry is temporarily unavailable. Please try again.", {
        reason: "chemistry_session_lookup_failed",
        retryable: true,
      });
    }
  }),
);

publicRouter.patch(
  "/chemistry/session/:token",
  validateParams(chemistryScanSessionParamSchema),
  asyncHandler(async (req, res) => {
    if (!chemistryEnabled()) {
      throw new AppError(503, "CHEMISTRY_UNAVAILABLE", "Chemistry is not enabled right now.", {
        reason: "chemistry_disabled",
      });
    }

    const parsed = chemistryScanSelectionSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw new AppError(400, "VALIDATION_ERROR", "Update your Chemistry selections before continuing.", {
        reason: "invalid_chemistry_selection",
        fields: parsed.error.flatten().fieldErrors,
      });
    }

    const token = (req.params as { token: string }).token;
    try {
      const session = await updateChemistryScanSessionSelection(token, parsed.data as ChemistrySessionCreateInput);
      res.json(await buildChemistryScanSessionResponse(req, session));
    } catch (error: any) {
      const reason = error?.message ?? "chemistry_session_update_failed";
      if (reason === "chemistry_scan_session_not_found" || reason === "chemistry_scan_session_closed") {
        throw new AppError(404, "NOT_FOUND", "Chemistry scan session not found.", { reason });
      }
      if (reason === "chemistry_scan_session_expired") {
        throw new AppError(410, "GONE", "Chemistry scan session expired. Start again from dashboard.", { reason });
      }
      if (reason === "chemistry_scan_session_profile_selection_unavailable") {
        throw new AppError(410, "GONE", "This Chemistry link does not support changing selected profile photos.", {
          reason,
        });
      }
      if (reason === "chemistry_selected_photos_required") {
        throw new AppError(400, "VALIDATION_ERROR", "Choose at least one profile photo for Chemistry.", {
          reason,
          fields: { selectedPhotoIds: ["Choose at least one profile photo for Chemistry."] },
        });
      }
      if (reason === "chemistry_modules_required") {
        throw new AppError(400, "VALIDATION_ERROR", "Choose at least one Chemistry module.", {
          reason,
          fields: { modules: ["Choose at least one Chemistry module."] },
        });
      }
      if (reason === "chemistry_body_consent_required") {
        throw new AppError(400, "VALIDATION_ERROR", "Body presentation requires separate consent.", {
          reason,
          fields: { bodyPresentationConfirmed: ["Body presentation requires separate consent."] },
        });
      }
      if (isChemistrySchemaError(error)) {
        throw new AppError(503, "CHEMISTRY_UNAVAILABLE", "Chemistry is temporarily unavailable. Please try again later.", {
          reason: "chemistry_schema_unavailable",
          retryable: true,
        });
      }
      console.error("[identity] chemistry selection update failed", {
        reason,
        code: error?.code ?? null,
        message: error instanceof Error ? error.message : String(error),
      });
      throw new AppError(503, "UPSTREAM_UNAVAILABLE", "Chemistry is temporarily unavailable. Please try again.", {
        reason: "chemistry_selection_update_unavailable",
        retryable: true,
      });
    }
  }),
);

publicRouter.post(
  "/chemistry/session/:token/upload",
  validateParams(chemistryScanSessionParamSchema),
  handleChemistryScanUpload,
  asyncHandler(async (req, res) => {
    if (!chemistryEnabled()) {
      throw new AppError(503, "CHEMISTRY_UNAVAILABLE", "Chemistry is not enabled right now.", {
        reason: "chemistry_disabled",
      });
    }
    const rawFile = req.file;
    const file = rawFile ? await normalizeChemistryUploadFile(rawFile) : null;
    if (!file) {
      throw new AppError(400, "VALIDATION_ERROR", "Upload a photo to continue.", {
        reason: "photo_required",
      });
    }
    const mimeType = normalizeUploadedMimeType(file);
    if (!["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"].includes(mimeType)) {
      throw new AppError(400, "VALIDATION_ERROR", "Upload a JPG, PNG, or WEBP image.", {
        reason: "invalid_photo_type",
      });
    }

    const token = (req.params as { token: string }).token;
    try {
      const result = await addChemistryPhotoFromScanSession(token, file);
      res.status(201).json({
        ok: true,
        photoId: result.photoId,
        uploaded: true,
      });
    } catch (error: any) {
      const reason = error?.message ?? "chemistry_upload_failed";
      if (reason === "chemistry_selected_profile_photos_only") {
        throw new AppError(
          410,
          "GONE",
          "Chemistry v2 uses the profile photos you already selected on dashboard. No extra uploads are needed here.",
          { reason },
        );
      }
      if (reason === "chemistry_scan_session_not_found" || reason === "chemistry_scan_session_closed") {
        throw new AppError(404, "NOT_FOUND", "Chemistry scan session not found.", { reason });
      }
      if (reason === "chemistry_scan_session_expired") {
        throw new AppError(410, "GONE", "Chemistry scan session expired. Start again from dashboard.", { reason });
      }
      if (reason === "chemistry_photo_limit" || reason === "chemistry_scan_upload_cap") {
        throw new AppError(403, "FORBIDDEN", "Chemistry upload limit reached for this scan.", { reason });
      }
      if (isChemistrySchemaError(error)) {
        throw new AppError(503, "CHEMISTRY_UNAVAILABLE", "Chemistry upload is temporarily unavailable. Please try again later.", {
          reason: "chemistry_schema_unavailable",
          retryable: true,
        });
      }
      if (isChemistryStorageError(reason)) {
        throw new AppError(503, "UPSTREAM_UNAVAILABLE", "Chemistry storage is temporarily unavailable. Please try again.", {
          reason: "chemistry_storage_unavailable",
          retryable: true,
        });
      }
      console.error("[identity] chemistry upload failed", {
        reason,
        code: error?.code ?? null,
        message: error instanceof Error ? error.message : String(error),
      });
      throw new AppError(503, "UPSTREAM_UNAVAILABLE", "Chemistry upload is temporarily unavailable. Please try again.", {
        reason: "chemistry_upload_unavailable",
        retryable: true,
      });
    }
  }),
);

publicRouter.post(
  "/chemistry/session/:token/complete",
  validateParams(chemistryScanSessionParamSchema),
  validateBody(chemistryScanCompleteSchema),
  asyncHandler(async (req, res) => {
    if (!chemistryEnabled()) {
      throw new AppError(503, "CHEMISTRY_UNAVAILABLE", "Chemistry is not enabled right now.", {
        reason: "chemistry_disabled",
      });
    }
    const token = (req.params as { token: string }).token;
    const payload = req.body as z.infer<typeof chemistryScanCompleteSchema>;
    try {
      const completed = await completeChemistryScanSession(token, {
        scannedAssets: payload.scannedAssets ?? 0,
        uploadedAssets: payload.uploadedAssets ?? 0,
      });
      enqueueChemistryProcessing(completed.userId);
      res.status(202).json({ ok: true, queued: true });
    } catch (error: any) {
      const reason = error?.message ?? "chemistry_scan_complete_failed";
      if (reason === "chemistry_scan_session_not_found" || reason === "chemistry_scan_session_closed") {
        throw new AppError(404, "NOT_FOUND", "Chemistry scan session not found.", { reason });
      }
      if (reason === "chemistry_scan_session_expired") {
        throw new AppError(410, "GONE", "Chemistry scan session expired. Start again from dashboard.", { reason });
      }
      if (isChemistrySchemaError(error)) {
        throw new AppError(503, "CHEMISTRY_UNAVAILABLE", "Chemistry is temporarily unavailable. Please try again later.", {
          reason: "chemistry_schema_unavailable",
          retryable: true,
        });
      }
      console.error("[identity] chemistry completion failed", {
        reason,
        code: error?.code ?? null,
        message: error instanceof Error ? error.message : String(error),
      });
      throw new AppError(503, "UPSTREAM_UNAVAILABLE", "Chemistry processing is temporarily unavailable. Please try again.", {
        reason: "chemistry_complete_unavailable",
        retryable: true,
      });
    }
  }),
);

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
    console.info("[identity] selfie uploaded", { userId: session.userId });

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
  const selfieReview = getBaselineSelfieIntakePolicy();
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
    selfieReview,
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
