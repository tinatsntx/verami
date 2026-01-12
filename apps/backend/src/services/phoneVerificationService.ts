import { Buffer } from "node:buffer";

import {
  phoneVerificationCheckSchema,
  phoneVerificationStartSchema,
  type PhoneVerificationCheckInput,
  type PhoneVerificationStartInput,
} from "@duet/shared";

import { prisma } from "../db/prisma";
import { maybeHandleAcceptedUser } from "./referralProgram";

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

export function resolveProvider() {
  return provider;
}

export async function startPhoneVerification(input: PhoneVerificationStartInput): Promise<StartResult> {
  const payload = phoneVerificationStartSchema.parse(input);
  const normalizedEmail = payload.email.trim().toLowerCase();
  const normalizedPhone = normalizePhone(payload.phone, payload.country);

  const user = await prisma.user.upsert({
    where: { email: normalizedEmail },
    update: {},
    create: { email: normalizedEmail, verified: false },
  });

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
      phone: normalizedPhone,
      error: error?.message || error,
    });
  }
  const normalizedTypeRaw =
    typeof carrierType === "string" && carrierType.trim().length ? carrierType.trim().toLowerCase() : "";
  const normalizedType = normalizedTypeRaw || "unknown";
  const isMobileLike = normalizedType === "mobile" || normalizedType === "wireless";
  console.log("[verify][phone] lookup", {
    phone: normalizedPhone,
    carrierType,
    normalizedType,
    carrierName,
  });
  if (!isMobileLike && normalizedType !== "unknown") {
    console.warn("[verify][phone] rejected non-mobile line", {
      phone: normalizedPhone,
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
      phone: normalizedPhone,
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
  const payload = phoneVerificationCheckSchema.parse(input);
  const normalizedEmail = payload.email.trim().toLowerCase();
  const normalizedPhone = normalizePhone(payload.phone, payload.country);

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
      const error = new Error("verification_code_invalid");
      (error as any).code = "verification_code_invalid";
      throw error;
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
    const error = new Error("verification_code_invalid");
    (error as any).code = "verification_code_invalid";
    throw error;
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
