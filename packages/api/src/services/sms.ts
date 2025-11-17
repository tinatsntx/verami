import { env } from "../config/env";
import { prisma } from "../lib/prisma";
import { getTwilioClient } from "../lib/twilio";
import { createLogger } from "../lib/logger";
import { smsFailedCounter, smsQueuedCounter, smsSentCounter } from "../analytics/metrics";

const logger = createLogger("sms-concierge");
const BRAND = env.APP_BRAND ?? "Verami";

function maskValue(value: string) {
  if (!value) return "";
  return value.slice(0, 2) + "***" + value.slice(-2);
}

function ensureBrand(body: string) {
  const trimmed = body.trim();
  if (trimmed.toLowerCase().startsWith(`${BRAND.toLowerCase()}:`)) {
    return trimmed;
  }
  return `${BRAND}: ${trimmed}`;
}

function ensureStopHelp(body: string) {
  const hasStop = /\bstop\b/i.test(body);
  const hasHelp = /\bhelp\b/i.test(body);
  if (hasStop && hasHelp) {
    return body;
  }
  return `${body} Reply STOP to opt out, HELP for help.`;
}

function finalizeBody(body: string) {
  const branded = ensureBrand(body);
  return ensureStopHelp(branded);
}

export async function sendSmsNow(userId: string, toE164: string, body: string, templateKey: string) {
  if (!env.TWILIO_MESSAGING_SERVICE_SID) {
    throw new Error("TWILIO_MESSAGING_SERVICE_SID missing");
  }
  const client = getTwilioClient();
  const finalBody = finalizeBody(body);
  try {
    const msg = await client.messages.create({
      to: toE164,
      messagingServiceSid: env.TWILIO_MESSAGING_SERVICE_SID,
      body: finalBody
    });
    await prisma.conciergeMessageLog.create({
      data: {
        userId,
        channel: "sms",
        template: templateKey,
        body,
        providerId: msg.sid,
        status: msg.status ?? "queued"
      }
    });
    smsSentCounter.add(1);
    return msg.sid;
  } catch (error) {
    smsFailedCounter.add(1);
    logger.error(
      { err: error, userId, to: maskValue(toE164), templateKey },
      "Failed to send SMS via Twilio"
    );
    await prisma.conciergeMessageLog.create({
      data: {
        userId,
        channel: "sms",
        template: templateKey,
        body,
        providerId: null,
        status: "failed",
        errorCode: (error as Error).message
      }
    });
    throw error;
  } finally {
    smsQueuedCounter.add(1);
  }
}
