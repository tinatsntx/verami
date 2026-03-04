import { Router } from "express";

import { AppError, asyncHandler } from "../middleware/errors";
import { optionalAuthMiddleware } from "../middleware/auth";
import { validateBody, validateQuery } from "../middleware/validate";
import {
  verificationStartSchema,
  verificationStatusQuerySchema,
  phoneVerificationStartSchema,
  phoneVerificationCheckSchema,
  phoneVerificationStatusQuerySchema,
  type VerificationStartInput,
  type PhoneVerificationStartInput,
  type PhoneVerificationCheckInput,
} from "../schemas/verification";
import { prisma } from "../db/prisma";
import { verificationProvider, type StoredStatus } from "../verify";
import { buildVerificationLevel } from "../services/verificationLevel";
import { isPhoneVerified } from "../services/phoneVerificationState";
import { verifyTurnstileToken } from "../services/turnstile";
import {
  startPhoneVerification,
  checkPhoneVerification,
  getPhoneVerificationStatus,
  resolveProvider as resolvePhoneProvider,
} from "../services/phoneVerificationService";

export const router = Router();

router.use(optionalAuthMiddleware());

const shouldDebug = (req: { get?: (header: string) => string | undefined }): boolean =>
  req.get?.("x-debug-phone") === "1";
const TURNSTILE_ERROR_MESSAGE = "Complete the security check and try again.";

const buildDebugPayload = (error: unknown) => {
  if (!error || typeof error !== "object") {
    return { code: null, name: null, message: null };
  }
  const record = error as { code?: unknown; name?: unknown; message?: unknown };
  const code =
    typeof record.code === "string"
      ? record.code
      : typeof record.code === "number"
        ? String(record.code)
        : null;
  return {
    code,
    name: typeof record.name === "string" ? record.name : null,
    message: typeof record.message === "string" ? record.message : null,
  };
};

router.post("/document/start", validateBody(verificationStartSchema), asyncHandler(async (req, res) => {
  const { email, documentType } = req.body as VerificationStartInput;
  const normalizedEmail = email.toLowerCase();

  const user = await ensureVerificationConsent(normalizedEmail);
  if (!user) {
    throw new AppError(404, "NOT_FOUND", "User not found", { reason: "user_not_found" });
  }

  if (!user.profile?.consentVerification) {
    throw new AppError(403, "FORBIDDEN", "Verification consent required", {
      reason: "verification_consent_required",
    });
  }

  let startResult: unknown = null;
  if (typeof verificationProvider.startCheck === "function") {
    startResult = await verificationProvider.startCheck({ email: normalizedEmail, documentType });
  }

  const fetchedStatus =
    typeof verificationProvider.getStatus === "function"
      ? await verificationProvider.getStatus(normalizedEmail)
      : null;

  const normalizedResult = normalizeStatus(startResult);
  const providerStatus: StoredStatus =
    fetchedStatus ??
    normalizedResult ?? {
      status: "pending",
      updatedAt: new Date().toISOString(),
    };

  await persistStatus(user.id, providerStatus);

  res.json({ ok: true, result: providerStatus });
}));

router.get("/status", asyncHandler(async (req, res) => {
  const rawEmail = typeof req.query.email === "string" ? req.query.email : null;

  if (rawEmail) {
    const validation = verificationStatusQuerySchema.safeParse({ email: rawEmail });
    if (!validation.success) {
      throw new AppError(400, "VALIDATION_ERROR", "Invalid request", {
        fields: { email: ["Enter a valid email address."] },
      });
    }

    const normalizedEmail = validation.data.email.toLowerCase();
    const user = await ensureVerificationConsent(normalizedEmail);
    if (!user) {
      return res.json({ ok: true, status: null });
    }

    if (!user.profile?.consentVerification) {
      throw new AppError(403, "FORBIDDEN", "Verification consent required", {
        reason: "verification_consent_required",
      });
    }

    const providerStatus =
      typeof verificationProvider.getStatus === "function"
        ? await verificationProvider.getStatus(normalizedEmail)
        : null;

    if (providerStatus) {
      await persistStatus(user.id, providerStatus);
    }

    return res.json({ ok: true, status: providerStatus ?? null });
  }

  const userId = req.user?.id;
  if (!userId) {
    throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      phoneVerified: true,
      phoneVerifiedAt: true,
      selfieStatus: true,
      phoneVerification: {
        select: {
          status: true,
          verifiedAt: true,
        },
      },
    },
  });
  if (!user) {
    throw new AppError(404, "NOT_FOUND", "User not found", { reason: "user_not_found" });
  }
  const phoneVerified = isPhoneVerified({
    phoneVerified: user.phoneVerified,
    phoneVerifiedAt: user.phoneVerifiedAt,
    phoneVerification: user.phoneVerification,
  });

  const verificationStatus = await prisma.verificationStatus.findUnique({
    where: { userId },
    select: { status: true },
  });

  const summary = buildVerificationLevel({
    phoneVerified,
    selfieStatus: user.selfieStatus,
    documentStatus: verificationStatus?.status ?? null,
  });

  res.json({ ok: true, ...summary });
}));

router.post("/phone/start", validateBody(phoneVerificationStartSchema), asyncHandler(async (req, res) => {
  const turnstile = await verifyTurnstileToken(readTurnstileToken(req), req.ip ?? undefined);
  if (!turnstile.success) {
    throw new AppError(400, "VALIDATION_ERROR", TURNSTILE_ERROR_MESSAGE, {
      reason: turnstile.reason === "missing_token" ? "turnstile_required" : "turnstile_failed",
      fields: { turnstileToken: [TURNSTILE_ERROR_MESSAGE] },
      retryable: turnstile.reason === "service_unavailable",
    });
  }
  try {
    const result = await startPhoneVerification(req.body as PhoneVerificationStartInput);
    res.json({ ok: true, result });
  } catch (error: any) {
    throw mapPhoneError(error, req, "start");
  }
}));

router.post("/phone/check", validateBody(phoneVerificationCheckSchema), asyncHandler(async (req, res) => {
  try {
    const result = await checkPhoneVerification(req.body as PhoneVerificationCheckInput);
    res.json({ ok: true, result });
  } catch (error: any) {
    throw mapPhoneError(error, req, "check");
  }
}));

router.get("/phone/status", validateQuery(phoneVerificationStatusQuerySchema), asyncHandler(async (req, res) => {
  const { email } = req.query as { email: string };
  const status = await getPhoneVerificationStatus(email);
  res.json({
    ok: true,
    status,
    provider: resolvePhoneProvider(),
  });
}));

async function ensureVerificationConsent(email: string) {
  return prisma.user.findUnique({
    where: { email },
    include: { profile: true },
  });
}

async function persistStatus(userId: string, status: StoredStatus) {
  await prisma.verificationStatus.upsert({
    where: { userId },
    create: {
      userId,
      provider: "mock",
      status: status.status,
      reference: status.reference ?? "mock",
      redactedUrl: status.redactedUrl ?? null,
    },
    update: {
      status: status.status,
      reference: status.reference ?? "mock",
      redactedUrl: status.redactedUrl ?? null,
    },
  });
}

function normalizeStatus(input: unknown): StoredStatus | null {
  if (!input || typeof input !== "object") {
    return null;
  }
  const record = input as Record<string, unknown>;
  if (typeof record.status !== "string") {
    return null;
  }
  return {
    status: record.status as StoredStatus["status"],
    updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : new Date().toISOString(),
    reference: typeof record.reference === "string" ? record.reference : null,
    redactedUrl: typeof record.redactedUrl === "string" ? record.redactedUrl : null,
  };
}

function readTurnstileToken(req: { get?: (header: string) => string | undefined; body?: unknown }): string | null {
  const headerToken = req.get?.("x-turnstile-token");
  if (typeof headerToken === "string" && headerToken.trim().length > 0) {
    return headerToken.trim();
  }
  const bodyToken = (req.body as { turnstileToken?: unknown } | undefined)?.turnstileToken;
  if (typeof bodyToken === "string" && bodyToken.trim().length > 0) {
    return bodyToken.trim();
  }
  return null;
}

function resolvePhoneErrorCode(error: unknown): string {
  if (!error || typeof error !== "object") {
    return "phone_verification_failed";
  }
  const record = error as { code?: unknown; message?: unknown };
  if (typeof record.code === "string" && record.code.trim().length) {
    return record.code.trim();
  }
  if (typeof record.code === "number" && Number.isFinite(record.code)) {
    return String(record.code);
  }
  if (typeof record.message === "string" && record.message.startsWith("twilio_")) {
    return record.message;
  }
  return "phone_verification_failed";
}

function mapPhoneError(error: unknown, req: { get?: (header: string) => string | undefined }, context: "start" | "check") {
  const code = resolvePhoneErrorCode(error);
  const debug = shouldDebug(req) ? buildDebugPayload(error) : null;

  if (code === "invalid_phone" || code === "phone_not_mobile") {
    return new AppError(400, "VALIDATION_ERROR", "Invalid phone number", {
      reason: code,
      fields: {
        phone: [code === "phone_not_mobile" ? "Use a mobile number for verification." : "Enter a valid phone number."],
      },
      ...(debug ? { debug } : {}),
    });
  }

  if (
    code === "verification_code_invalid" ||
    code === "phone_verification_not_started" ||
    code === "phone_mismatch" ||
    code === "phone_already_in_use"
  ) {
    const message =
      code === "phone_verification_not_started"
        ? "Start phone verification before checking a code."
        : code === "phone_already_in_use"
          ? "That phone number is already in use."
          : code === "phone_mismatch"
            ? "That phone number does not match the one being verified."
          : "The verification code is invalid.";
    const field =
      code === "verification_code_invalid"
        ? "code"
        : context === "start"
          ? "phone"
          : "phone";
    return new AppError(400, "VALIDATION_ERROR", message, {
      reason: code,
      fields: {
        [field]: [message],
      },
      ...(debug ? { debug } : {}),
    });
  }

  if (code.startsWith("twilio")) {
    return new AppError(503, "UPSTREAM_UNAVAILABLE", "Phone verification is temporarily unavailable. Please try again.", {
      reason: code,
      service: "twilio",
      retryable: true,
      ...(debug ? { debug } : {}),
    });
  }

  return new AppError(500, "INTERNAL_ERROR", "Phone verification failed", {
    reason: code,
    ...(debug ? { debug } : {}),
  });
}
