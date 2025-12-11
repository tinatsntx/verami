import { DateTime } from "luxon";
import { prisma } from "../lib/prisma";
import { renderTemplate } from "./templates";
import { sendSmsNow } from "./sms";
import { bumpQuota, canSendToday, getLocalNow, isWithinQuietHours, nextQuietHoursExit, nextQuotaReset } from "./smsPolicy";

export type ConciergeSmsPayload = {
  userId: string;
  templateKey: string;
  params?: Record<string, string>;
};

export type BlockReason = "QUIET_HOURS" | "DAILY_CAP";

export type ConciergeSmsResult =
  | { kind: "sent"; sid: string }
  | { kind: "delayed"; reason: BlockReason; delayMs: number };

export class SmsConciergeError extends Error {
  status: number;
  code: string;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function ensureValidLocalNow(timezone?: string) {
  let localNow = getLocalNow(timezone);
  if (!localNow.isValid) {
    localNow = DateTime.now().setZone("UTC");
  }
  return localNow;
}

type UserContact = {
  userId: string;
  e164: string;
  smsOptIn: boolean;
  timezone?: string;
};

async function loadContact(userId: string): Promise<UserContact> {
  const contact = await prisma.userContactPref.findUnique({
    where: { userId },
    select: { userId: true, e164: true, smsOptIn: true, timezone: true }
  });
  if (!contact || !contact.e164) {
    throw new SmsConciergeError("NO_CONTACT", "User does not have a verified E164 contact", 404);
  }
  if (!contact.smsOptIn) {
    throw new SmsConciergeError("NOT_OPTED_IN", "User has not opted into concierge SMS", 409);
  }
  const e164: string = contact.e164 ?? "";
  if (!e164) {
    throw new SmsConciergeError("NO_CONTACT", "User does not have a verified E164 contact", 404);
  }
  return {
    userId: contact.userId,
    e164,
    smsOptIn: contact.smsOptIn,
    timezone: contact.timezone ?? undefined
  };
}

type EvaluationBlocked = {
  contact: Awaited<ReturnType<typeof loadContact>>;
  localDay: string;
  blockReason: BlockReason;
  delayMs: number;
};

type EvaluationOk = {
  contact: Awaited<ReturnType<typeof loadContact>>;
  localDay: string;
};

async function evaluateWindow(userId: string): Promise<EvaluationBlocked | EvaluationOk> {
  const contact = await loadContact(userId);
  const localNow = ensureValidLocalNow(contact.timezone ?? undefined);
  const localDay = localNow.toISODate();
  if (!localDay) {
    throw new SmsConciergeError("TIMEZONE_ERROR", "Could not determine local day for user", 500);
  }

  if (isWithinQuietHours(localNow)) {
    const resumeAt = nextQuietHoursExit(localNow);
    const delayMs = Math.max(1000, Math.round(resumeAt.diff(localNow).as("milliseconds")));
    return { contact, localDay, blockReason: "QUIET_HOURS" as BlockReason, delayMs };
  }

  if (!(await canSendToday(userId, localDay))) {
    const resumeAt = nextQuotaReset(localNow);
    const delayMs = Math.max(1000, Math.round(resumeAt.diff(localNow).as("milliseconds")));
    return { contact, localDay, blockReason: "DAILY_CAP" as BlockReason, delayMs };
  }

  return { contact, localDay };
}

export async function sendConciergeMessage(payload: ConciergeSmsPayload): Promise<ConciergeSmsResult> {
  const evaluation = await evaluateWindow(payload.userId);
  if ("blockReason" in evaluation) {
    return {
      kind: "delayed",
      reason: evaluation.blockReason,
      delayMs: evaluation.delayMs
    };
  }

  const body = await renderTemplate(payload.templateKey, payload.params ?? {});
  const toE164: string = evaluation.contact.e164;
  if (typeof toE164 !== "string" || !toE164.length) {
    throw new SmsConciergeError("NO_CONTACT", "User does not have a verified E164 contact", 404);
  }
  const sid = await sendSmsNow(payload.userId, toE164, body, payload.templateKey);
  await bumpQuota(payload.userId, evaluation.localDay);
  return { kind: "sent", sid };
}
