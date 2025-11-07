import twilio, { Twilio } from "twilio";
import { env } from "../config/env";

let client: Twilio | null = null;

export function getTwilioClient() {
  if (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN) {
    throw new Error("Twilio credentials missing");
  }
  if (!client) {
    client = twilio(env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN, { lazyLoading: true });
  }
  return client;
}
