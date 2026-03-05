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

const client = !useMockVerify && accountSid && authToken ? twilio(accountSid, authToken) : null;
const MOCK_VALID_CODES = new Set(["000000", "123456"]);

export function normalizePhoneNumber(input: string): string | null {
  const parsed = parsePhoneNumberFromString(input);
  if (!parsed || !parsed.isValid()) {
    return null;
  }
  return parsed.number;
}

export async function sendVerificationCode(phoneNumber: string): Promise<void> {
  if (useMockVerify) {
    return;
  }
  if (!client || !verifyServiceSid) {
    throw new Error("Twilio verify not configured");
  }
  await client.verify.v2.services(verifyServiceSid).verifications.create({
    to: phoneNumber,
    channel: "sms",
  });
}

export async function checkVerificationCode(phoneNumber: string, code: string): Promise<boolean> {
  if (useMockVerify) {
    return MOCK_VALID_CODES.size === 0 ? true : MOCK_VALID_CODES.has(code);
  }
  if (!client || !verifyServiceSid) {
    throw new Error("Twilio verify not configured");
  }
  const result = await client.verify.v2.services(verifyServiceSid).verificationChecks.create({
    to: phoneNumber,
    code,
  });
  return result.status === "approved";
}
