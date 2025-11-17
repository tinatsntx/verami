import { Router } from "express";
import twilio from "twilio";
import { prisma } from "../lib/prisma";
import { env } from "../config/env";
import { smsOptInCounter, smsOptOutCounter } from "../analytics/metrics";
import { createLogger } from "../lib/logger";

const router = Router();
const logger = createLogger("twilio-sms-webhook");

const STOP_KEYWORDS = ["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT"];
const START_KEYWORDS = ["START", "YES", "UNSTOP"];
const HELP_KEYWORDS = ["HELP", "INFO"];

export function classifyKeyword(body: string) {
  const normalized = (body || "").trim().toUpperCase();
  if (STOP_KEYWORDS.includes(normalized)) return "STOP";
  if (START_KEYWORDS.includes(normalized)) return "START";
  if (HELP_KEYWORDS.includes(normalized)) return "HELP";
  return null;
}

async function updateOptState(e164: string, action: "START" | "STOP") {
  const contact = await prisma.userContactPref.findFirst({
    where: { e164 }
  });
  if (!contact) return;
  await prisma.userContactPref.update({
    where: { userId: contact.userId },
    data: { smsOptIn: action === "START" }
  });
  await prisma.conciergeOptIn.upsert({
    where: { userId: contact.userId },
    update: {
      status: action === "START" ? "opted_in" : "opted_out",
      channel: "sms",
      source: "keyword",
      ts: new Date()
    },
    create: {
      userId: contact.userId,
      channel: "sms",
      status: action === "START" ? "opted_in" : "opted_out",
      source: "keyword"
    }
  });
  if (action === "START") {
    smsOptInCounter.add(1);
  } else {
    smsOptOutCounter.add(1);
  }
}

router.post("/webhooks/twilio/sms", async (req, res) => {
  const signature = req.get("x-twilio-signature") ?? "";
  const requestUrl = `${env.PUBLIC_BASE_URL}${req.originalUrl}`;
  const valid = twilio.validateRequest(env.TWILIO_AUTH_TOKEN, signature, requestUrl, req.body);
  if (!valid) {
    logger.warn({ path: req.originalUrl }, "Twilio signature validation failed");
    return res.type("text/xml").status(403).send("<Response></Response>");
  }

  const { From, To, Body, MessageSid } = req.body ?? {};
  const keyword = classifyKeyword(Body);

  await prisma.inboundMessage.create({
    data: {
      fromE164: From,
      toE164: To,
      body: Body,
      keyword,
      raw: req.body
    }
  });

  if (keyword === "STOP") {
    await updateOptState(From, "STOP");
    return res.type("text/xml").status(200).send("<Response></Response>");
  }
  if (keyword === "START") {
    await updateOptState(From, "START");
    return res.type("text/xml").status(200).send("<Response></Response>");
  }
  if (keyword === "HELP") {
    const helpText = `${env.APP_BRAND} support: Email ${env.APP_SUPPORT_EMAIL} or reply START to opt in, STOP to opt out.`;
    return res
      .type("text/xml")
      .status(200)
      .send(`<Response><Message>${helpText}</Message></Response>`);
  }

  logger.info({ from: From, sid: MessageSid }, "Received concierge SMS inbound message");
  return res.type("text/xml").status(200).send("<Response></Response>");
});

export default router;
