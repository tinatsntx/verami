import twilio from "twilio";
import { parsePhoneNumberFromString } from "libphonenumber-js";

import { getOptionalEnv } from "../shared/env.js";

const accountSid = getOptionalEnv("TWILIO_ACCOUNT_SID");
const authToken = getOptionalEnv("TWILIO_AUTH_TOKEN");
const verifyServiceSid = getOptionalEnv("TWILIO_VERIFY_SERVICE_SID");
const explicitPhoneProvider = String(process.env.PHONE_VERIFICATION_PROVIDER ?? "").trim().toLowerCase();
const twilioConfigured = Boolean(accountSid && authToken && verifyServiceSid);
const phoneProvider = explicitPhoneProvider || (twilioConfigured ? "twilio" : "mock");
const useMockVerify = phoneProvider !== "twilio";
const isProduction = (process.env.NODE_ENV ?? "").toLowerCase() === "production";

const client = !useMockVerify && accountSid && authToken ? twilio(accountSid, authToken) : null;
const MOCK_VALID_CODES = new Set(["000000", "123456"]);

function assertProviderReady(): void {
  if (useMockVerify) {
    if (isProduction) {
      throw new Error("phone_verify_provider_misconfigured");
    }
    return;
  }
  if (!client || !verifyServiceSid) {
    throw new Error("twilio_not_configured");
  }
}

export function normalizePhoneNumber(input: string): string | null {
  const parsed = parsePhoneNumberFromString(input);
  if (!parsed || !parsed.isValid()) {
    return null;
  }
  return parsed.number;
}

export async function sendVerificationCode(phoneNumber: string): Promise<void> {
  assertProviderReady();
  if (useMockVerify) {
    return;
  }
  const twilioClient = client!;
  const serviceSid = verifyServiceSid!;
  await twilioClient.verify.v2.services(serviceSid).verifications.create({
    to: phoneNumber,
    channel: "sms",
  });
}

export async function checkVerificationCode(phoneNumber: string, code: string): Promise<boolean> {
  assertProviderReady();
  if (useMockVerify) {
    return MOCK_VALID_CODES.size === 0 ? true : MOCK_VALID_CODES.has(code);
  }
  const twilioClient = client!;
  const serviceSid = verifyServiceSid!;
  const result = await twilioClient.verify.v2.services(serviceSid).verificationChecks.create({
    to: phoneNumber,
    code,
  });
  return result.status === "approved";
}
