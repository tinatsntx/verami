import { Buffer } from "node:buffer";

import {
  phoneVerificationCheckSchema,
  phoneVerificationStartSchema,
  type PhoneVerificationCheckInput,
  type PhoneVerificationStartInput,
} from "@duet/shared";

import { prisma } from "../db/prisma";
import { maybeHandleAcceptedUser } from "./referralProgram";
import { notifyNewAccountSignup } from "./signupNotification";

type VerificationStatus = "pending" | "approved" | "canceled" | "denied";

type StartResult = {
  ok: boolean;
  status: VerificationStatus;
  phone: string;
  carrierType?: string | null;
  carrierName?: string | null;
  verificationSid?: string | null;
  mockCode?: string | null;
};

type CheckResult = {
  ok: boolean;
  status: VerificationStatus;
  phone: string;
  carrierType?: string | null;
  carrierName?: string | null;
  verifiedAt?: string | null;
  mockCode?: string | null;
};

const MOCK_CODE = process.env.PHONE_VERIFICATION_MOCK_CODE ?? "000000";

const accountSid = process.env.TWILIO_ACCOUNT_SID ?? "";
const authToken = process.env.TWILIO_AUTH_TOKEN ?? "";
const serviceSid = process.env.TWILIO_VERIFY_SERVICE_SID ?? "";
const defaultCountry = process.env.PHONE_DEFAULT_COUNTRY ?? "US";

const provider =
  (process.env.PHONE_VERIFICATION_PROVIDER ?? (accountSid && authToken && serviceSid ? "twilio" : "mock"))
    .trim()
    .toLowerCase() || "mock";

const isTwilio = provider === "twilio";

const PHONE_SEND_COOLDOWN_MS = readPositiveInt("PHONE_VERIFICATION_SEND_COOLDOWN_MS", 45_000);
const PHONE_DUPLICATE_WINDOW_MS = readPositiveInt("PHONE_VERIFICATION_DUPLICATE_WINDOW_MS", 24 * 60 * 60 * 1000);
const PHONE_CHECK_WINDOW_MS = readPositiveInt("PHONE_VERIFICATION_CHECK_WINDOW_MS", 15 * 60 * 1000);
const PHONE_CHECK_MAX_ATTEMPTS = readPositiveInt("PHONE_VERIFICATION_CHECK_MAX_ATTEMPTS", 6);
const PHONE_CHECK_LOCK_MS = readPositiveInt("PHONE_VERIFICATION_CHECK_LOCK_MS", 15 * 60 * 1000);

type CheckAttemptState = {
  count: number;
  resetAt: number;
  lockUntil: number | null;
};

const checkAttemptBuckets = new Map<string, CheckAttemptState>();

const COUNTRY_DIAL_CODES: Record<string, string> = {
  US: "1",
  CA: "1",
  MX: "52",
  GB: "44",
  IE: "353",
  AU: "61",
  NZ: "64",
  SG: "65",
  IN: "91",
};

function readPositiveInt(name: string, fallback: number): number {
  const raw = process.env[name];
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.floor(parsed);
}

function buildPhoneError(code: string, extras?: Record<string, unknown>) {
  const error = new Error(code);
  (error as any).code = code;
  if (extras) {
    Object.assign(error as any, extras);
  }
  return error;
}

function maskPhoneForLog(phone: string): string {
  if (phone.length <= 4) {
    return "redacted";
  }
  return `${phone.slice(0, 2)}***${phone.slice(-2)}`;
}

function checkAttemptKey(email: string, phone: string): string {
  return `${email}:${phone}`;
}

function assertCheckAttemptsAllowed(email: string, phone: string): void {
  const key = checkAttemptKey(email, phone);
  const now = Date.now();
  const state = checkAttemptBuckets.get(key);
  if (!state) {
    return;
  }
  if (state.lockUntil && state.lockUntil > now) {
    throw buildPhoneError("verification_code_locked", {
      retryAfterSeconds: Math.max(1, Math.ceil((state.lockUntil - now) / 1000)),
    });
  }
  if (state.lockUntil && state.lockUntil <= now) {
    checkAttemptBuckets.delete(key);
    return;
  }
  if (state.resetAt <= now) {
    checkAttemptBuckets.delete(key);
  }
}

function markFailedCheckAttempt(email: string, phone: string): { locked: boolean; retryAfterSeconds: number } {
  const key = checkAttemptKey(email, phone);
  const now = Date.now();
  const existing = checkAttemptBuckets.get(key);

  if (!existing || existing.resetAt <= now) {
    checkAttemptBuckets.set(key, {
      count: 1,
      resetAt: now + PHONE_CHECK_WINDOW_MS,
      lockUntil: null,
    });
    return { locked: false, retryAfterSeconds: 0 };
  }

  existing.count += 1;
  if (existing.count >= PHONE_CHECK_MAX_ATTEMPTS) {
    existing.lockUntil = now + PHONE_CHECK_LOCK_MS;
    return {
      locked: true,
      retryAfterSeconds: Math.max(1, Math.ceil(PHONE_CHECK_LOCK_MS / 1000)),
    };
  }

  return { locked: false, retryAfterSeconds: 0 };
}

function clearCheckAttempts(email: string, phone: string): void {
  checkAttemptBuckets.delete(checkAttemptKey(email, phone));
}

export function resolveProvider() {
  return provider;
}

export function assertPhoneVerificationProviderAvailable(): void {
  if (process.env.NODE_ENV !== "production") return;
  if (!isTwilio || !accountSid || !authToken || !serviceSid) {
    throw buildPhoneError("phone_provider_unavailable");
  }
}

export async function startPhoneVerification(input: PhoneVerificationStartInput): Promise<StartResult> {
  assertPhoneVerificationProviderAvailable();
  const payload = phoneVerificationStartSchema.parse(input);
  const normalizedEmail = payload.email.trim().toLowerCase();
  const normalizedPhone = normalizePhone(payload.phone, payload.country);

  const existingUser = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true },
  });
  const user = await prisma.user.upsert({
    where: { email: normalizedEmail },
    update: {},
    create: { email: normalizedEmail, verified: false },
    include: {
      phoneVerification: {
        select: {
          phone: true,
          lastCodeSentAt: true,
        },
      },
    },
  });
  if (!existingUser) {
    void notifyNewAccountSignup({
      email: normalizedEmail,
      userId: user.id,
      source: "phone_verification_start",
    });
  }

  const nowMs = Date.now();
  const lastCodeSentAt = user.phoneVerification?.lastCodeSentAt?.getTime() ?? null;
  const isSamePhone = user.phoneVerification?.phone === normalizedPhone;
  if (lastCodeSentAt && isSamePhone) {
    const elapsedMs = nowMs - lastCodeSentAt;
    if (elapsedMs >= 0 && elapsedMs < PHONE_SEND_COOLDOWN_MS) {
      throw buildPhoneError("phone_send_cooldown", {
        retryAfterSeconds: Math.max(1, Math.ceil((PHONE_SEND_COOLDOWN_MS - elapsedMs) / 1000)),
      });
    }
  }

  await assertPhoneNotUsedByAnotherAccount(user.id, normalizedPhone);

  if (!isTwilio) {
    const now = new Date();
    await prisma.phoneVerification.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        phone: normalizedPhone,
        status: "pending",
        lastCodeSentAt: now,
      },
      update: {
        phone: normalizedPhone,
        status: "pending",
        lastCodeSentAt: now,
        verifiedAt: null,
        lineType: "mobile",
      },
    });

    return {
      ok: true,
      status: "pending",
      phone: normalizedPhone,
      carrierType: "mobile",
      mockCode: MOCK_CODE,
    };
  }

  let carrierType: string | null = null;
  let carrierName: string | null = null;
  try {
    const lookup = await lookupCarrier(normalizedPhone);
    carrierType = lookup.carrierType;
    carrierName = lookup.carrierName;
  } catch (error: any) {
    console.warn("[verify][phone] carrier lookup failed; proceeding without carrier classification", {
      phone: maskPhoneForLog(normalizedPhone),
      error: error?.message || error,
    });
  }
  const normalizedTypeRaw =
    typeof carrierType === "string" && carrierType.trim().length ? carrierType.trim().toLowerCase() : "";
  const normalizedType = normalizedTypeRaw || "unknown";
  const isMobileLike = normalizedType === "mobile" || normalizedType === "wireless";
  console.info("[verify][phone] lookup", {
    phone: maskPhoneForLog(normalizedPhone),
    carrierType,
    normalizedType,
    carrierName,
  });
  if (!isMobileLike && normalizedType !== "unknown") {
    console.warn("[verify][phone] rejected non-mobile line", {
      phone: maskPhoneForLog(normalizedPhone),
      carrierType,
      normalizedType,
      carrierName,
    });
    const error = new Error("phone_not_mobile");
    (error as any).code = "phone_not_mobile";
    throw error;
  }

  if (normalizedType === "unknown") {
    console.warn("[verify][phone] proceeding with phone that lacks carrier classification", {
      phone: maskPhoneForLog(normalizedPhone),
      carrierName,
    });
  }

  const verification = await sendVerification(normalizedPhone);

  const now = new Date();

  await prisma.$transaction([
    prisma.phoneVerification.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        phone: normalizedPhone,
        status: verification.status ?? "pending",
        latestVerificationSid: verification.sid ?? null,
        carrierName,
        lineType: normalizedType,
        lastCodeSentAt: now,
      },
      update: {
        phone: normalizedPhone,
        status: verification.status ?? "pending",
        latestVerificationSid: verification.sid ?? null,
        carrierName,
        lineType: normalizedType,
        lastCodeSentAt: now,
        verifiedAt: null,
      },
    }),
    prisma.user.update({
      where: { id: user.id },
      data: {
        phoneCarrierName: carrierName,
          phoneCarrierType: normalizedType,
        phoneVerifiedAt: null,
      },
    }),
  ]);

  return {
    ok: true,
    status: (verification.status as VerificationStatus) ?? "pending",
    verificationSid: verification.sid ?? null,
    phone: normalizedPhone,
    carrierName,
    carrierType: normalizedType,
  };
}

export async function checkPhoneVerification(input: PhoneVerificationCheckInput): Promise<CheckResult> {
  assertPhoneVerificationProviderAvailable();
  const payload = phoneVerificationCheckSchema.parse(input);
  const normalizedEmail = payload.email.trim().toLowerCase();
  const normalizedPhone = normalizePhone(payload.phone, payload.country);

  assertCheckAttemptsAllowed(normalizedEmail, normalizedPhone);

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    include: { phoneVerification: true },
  });

  if (!user || !user.phoneVerification) {
    const error = new Error("phone_verification_not_started");
    (error as any).code = "phone_verification_not_started";
    throw error;
  }

  if (user.phoneVerification.phone !== normalizedPhone) {
    const error = new Error("phone_mismatch");
    (error as any).code = "phone_mismatch";
    throw error;
  }

  if (!isTwilio) {
    if (payload.code !== MOCK_CODE) {
      const failed = markFailedCheckAttempt(normalizedEmail, normalizedPhone);
      if (failed.locked) {
        throw buildPhoneError("verification_attempts_exceeded", {
          retryAfterSeconds: failed.retryAfterSeconds,
        });
      }
      throw buildPhoneError("verification_code_invalid");
    }
    const now = new Date();
    await prisma.$transaction([
      prisma.phoneVerification.update({
        where: { userId: user.id },
        data: {
          status: "approved",
          verifiedAt: now,
        },
      }),
      prisma.user.update({
        where: { id: user.id },
        data: {
          phone: normalizedPhone,
          phoneVerified: true,
          phoneVerifiedAt: now,
          phoneCarrierType: user.phoneVerification.lineType,
          phoneCarrierName: user.phoneVerification.carrierName,
        },
      }),
    ]);

    await maybeHandleAcceptedUser(user.id);
    clearCheckAttempts(normalizedEmail, normalizedPhone);

    return {
      ok: true,
      status: "approved",
      phone: normalizedPhone,
      carrierType: user.phoneVerification.lineType,
      carrierName: user.phoneVerification.carrierName,
      verifiedAt: now.toISOString(),
      mockCode: MOCK_CODE,
    };
  }

  const verification = await checkVerification(normalizedPhone, payload.code);

  if (verification.status !== "approved") {
    const failed = markFailedCheckAttempt(normalizedEmail, normalizedPhone);
    if (failed.locked) {
      throw buildPhoneError("verification_attempts_exceeded", {
        retryAfterSeconds: failed.retryAfterSeconds,
      });
    }
    throw buildPhoneError("verification_code_invalid");
  }

  const now = new Date();
  try {
    await prisma.$transaction([
      prisma.phoneVerification.update({
        where: { userId: user.id },
        data: {
          status: verification.status,
          verifiedAt: now,
          latestCheckSid: verification.sid ?? null,
        },
      }),
      prisma.user.update({
        where: { id: user.id },
        data: {
          phone: normalizedPhone,
          phoneVerified: true,
          phoneVerifiedAt: now,
          phoneCarrierType: user.phoneVerification.lineType,
          phoneCarrierName: user.phoneVerification.carrierName,
        },
      }),
    ]);
  } catch (error: any) {
    if (error?.code === "P2002" || error?.meta?.target?.includes("phone")) {
      const uniqueError = new Error("phone_already_in_use");
      (uniqueError as any).code = "phone_already_in_use";
      throw uniqueError;
    }
    throw error;
  }

  await maybeHandleAcceptedUser(user.id);
  clearCheckAttempts(normalizedEmail, normalizedPhone);

  return {
    ok: true,
    status: verification.status as VerificationStatus,
    phone: normalizedPhone,
    carrierType: user.phoneVerification.lineType,
    carrierName: user.phoneVerification.carrierName,
    verifiedAt: now.toISOString(),
  };
}

export async function getPhoneVerificationStatus(email: string) {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: {
      phone: true,
      phoneVerifiedAt: true,
      phoneCarrierType: true,
      phoneCarrierName: true,
      phoneVerification: true,
    },
  });

  if (!user || !user.phoneVerification) {
    return null;
  }

  const status = user.phoneVerification.status as VerificationStatus;
  return {
    status,
    phone: user.phoneVerification.phone,
    carrierType: user.phoneVerification.lineType,
    carrierName: user.phoneVerification.carrierName,
    verifiedAt: user.phoneVerifiedAt ?? user.phoneVerification.verifiedAt,
    lastSentAt: user.phoneVerification.lastCodeSentAt,
    provider: provider,
  };
}

async function assertPhoneNotUsedByAnotherAccount(userId: string, normalizedPhone: string): Promise<void> {
  const existingUser = await prisma.user.findFirst({
    where: {
      id: { not: userId },
      OR: [
        { phone: normalizedPhone },
        {
          AND: [
            { phoneNumber: normalizedPhone },
            { phoneVerified: true },
          ],
        },
      ],
    },
    select: { id: true },
  });

  if (existingUser) {
    throw buildPhoneError("phone_already_in_use");
  }

  const duplicateWindowStart = new Date(Date.now() - PHONE_DUPLICATE_WINDOW_MS);
  const existingVerification = await prisma.phoneVerification.findFirst({
    where: {
      userId: { not: userId },
      phone: normalizedPhone,
      OR: [
        { verifiedAt: { not: null } },
        { lastCodeSentAt: { gte: duplicateWindowStart } },
        { updatedAt: { gte: duplicateWindowStart } },
      ],
    },
    select: { id: true },
  });

  if (existingVerification) {
    throw buildPhoneError("phone_already_in_use");
  }
}

export function resetPhoneVerificationAttemptGuards(): void {
  checkAttemptBuckets.clear();
}

function normalizePhone(raw: string, country?: string) {
  const trimmed = raw.trim();
  if (!trimmed) {
    const err = new Error("invalid_phone");
    (err as any).code = "invalid_phone";
    throw err;
  }
  const cleaned = trimmed.replace(/[^+\d]/g, "");
  if (!cleaned) {
    const err = new Error("invalid_phone");
    (err as any).code = "invalid_phone";
    throw err;
  }

  const hasPlus = cleaned.startsWith("+");
  if (cleaned.indexOf("+", 1) !== -1) {
    const err = new Error("invalid_phone");
    (err as any).code = "invalid_phone";
    throw err;
  }
  const digits = cleaned.replace(/\D/g, "");

  if (hasPlus) {
    const normalized = `+${digits}`;
    if (normalized.length < 8 || normalized.length > 17) {
      const err = new Error("invalid_phone");
      (err as any).code = "invalid_phone";
      throw err;
    }
    return normalized;
  }

  if (digits.length < 7 || digits.length > 15) {
    const err = new Error("invalid_phone");
    (err as any).code = "invalid_phone";
    throw err;
  }

  const region = (country ?? defaultCountry).toUpperCase();
  const dialCode = COUNTRY_DIAL_CODES[region] ?? COUNTRY_DIAL_CODES[defaultCountry.toUpperCase()] ?? "1";
  return `+${dialCode}${digits}`;
}

type CarrierLookupResult = {
  carrierType: string | null;
  carrierName: string | null;
};

async function lookupCarrier(phone: string): Promise<CarrierLookupResult> {
  const url = new URL(`https://lookups.twilio.com/v2/PhoneNumbers/${encodeURIComponent(phone)}`);
  url.searchParams.set("Type", "carrier");

  let response: Response;
  try {
    response = await fetch(url.toString(), {
      headers: {
        Authorization: buildAuthHeader(),
      },
    });
  } catch (error: any) {
    const fetchError = new Error("twilio_lookup_failed");
    (fetchError as any).code = "twilio_lookup_failed";
    (fetchError as any).cause = error;
    throw fetchError;
  }

  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    const error = new Error(payload?.code ? `twilio_lookup_${payload.code}` : "twilio_lookup_failed");
    (error as any).code = payload?.code ?? "twilio_lookup_failed";
    throw error;
  }

  const data = (await response.json()) as {
    phoneNumber?: string;
    carrier?: { name?: string; type?: string };
  };

  return {
    carrierType: data?.carrier?.type?.toLowerCase() ?? null,
    carrierName: data?.carrier?.name ?? null,
  };
}

async function sendVerification(phone: string): Promise<{ sid?: string | null; status?: VerificationStatus }> {
  if (!serviceSid) {
    const error = new Error("twilio_not_configured");
    (error as any).code = "twilio_not_configured";
    throw error;
  }
  const url = new URL(`https://verify.twilio.com/v2/Services/${serviceSid}/Verifications`);
  const body = new URLSearchParams({
    To: phone,
    Channel: "sms",
  });

  let response: Response;
  try {
    response = await fetch(url.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: buildAuthHeader(),
      },
      body: body.toString(),
    });
  } catch (error: any) {
    const fetchError = new Error("twilio_verification_failed");
    (fetchError as any).code = "twilio_verification_failed";
    (fetchError as any).cause = error;
    throw fetchError;
  }

  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    const error = new Error(payload?.code ? `twilio_verification_${payload.code}` : "twilio_verification_failed");
    (error as any).code = payload?.code ?? "twilio_verification_failed";
    throw error;
  }

  const data = (await response.json()) as { sid?: string; status?: VerificationStatus };
  return data;
}

async function checkVerification(phone: string, code: string) {
  if (!serviceSid) {
    const error = new Error("twilio_not_configured");
    (error as any).code = "twilio_not_configured";
    throw error;
  }
  const url = new URL(`https://verify.twilio.com/v2/Services/${serviceSid}/VerificationCheck`);
  const body = new URLSearchParams({
    To: phone,
    Code: code,
  });

  let response: Response;
  try {
    response = await fetch(url.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: buildAuthHeader(),
      },
      body: body.toString(),
    });
  } catch (error: any) {
    const fetchError = new Error("twilio_check_failed");
    (fetchError as any).code = "twilio_check_failed";
    (fetchError as any).cause = error;
    throw fetchError;
  }

  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    const error = new Error(payload?.code ? `twilio_check_${payload.code}` : "twilio_check_failed");
    (error as any).code = payload?.code ?? "twilio_check_failed";
    throw error;
  }

  const data = (await response.json()) as { sid?: string; status: VerificationStatus };
  return data;
}

function buildAuthHeader() {
  if (!accountSid || !authToken) {
    const error = new Error("twilio_not_configured");
    (error as any).code = "twilio_not_configured";
    throw error;
  }
  const credentials = `${accountSid}:${authToken}`;
  const encoded = Buffer.from(credentials).toString("base64");
  return `Basic ${encoded}`;
}
