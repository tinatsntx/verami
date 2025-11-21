import twilio from "twilio";
import { parsePhoneNumberFromString } from "libphonenumber-js";

import { getEnv } from "../shared/env.js";

const accountSid = getEnv("TWILIO_ACCOUNT_SID");
const authToken = getEnv("TWILIO_AUTH_TOKEN");
const verifyServiceSid = getEnv("TWILIO_VERIFY_SERVICE_SID");

const client = twilio(accountSid, authToken);

export function normalizePhoneNumber(input: string): string | null {
  const parsed = parsePhoneNumberFromString(input);
  if (!parsed || !parsed.isValid()) {
    return null;
  }
  return parsed.number;
}

export async function sendVerificationCode(phoneNumber: string): Promise<void> {
  await client.verify.v2.services(verifyServiceSid).verifications.create({
    to: phoneNumber,
    channel: "sms",
  });
}

export async function checkVerificationCode(phoneNumber: string, code: string): Promise<boolean> {
  const result = await client.verify.v2.services(verifyServiceSid).verificationChecks.create({
    to: phoneNumber,
    code,
  });
  return result.status === "approved";
}
