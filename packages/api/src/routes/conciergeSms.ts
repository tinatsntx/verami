import { Router } from "express";
import { z } from "zod";
import { authMiddleware } from "../middleware/auth";
import { requireFlag } from "../middleware/requireFlag";
import { SmsConciergeError, sendConciergeMessage } from "../services/conciergeSmsService";
import { enqueueSmsSendJob } from "../jobs/smsSendJob";
import { getDefaultQueue } from "../lib/queues";
import { prisma } from "../lib/prisma";
import { smsOptInCounter, smsOptOutCounter } from "../analytics/metrics";
import { rateLimit } from "../middleware/rateLimit";
import { env } from "../config/env";

const router = Router();
const messagingLimiter = rateLimit({
  name: "messaging",
  limit: env.RATE_LIMIT_MESSAGING_PER_MINUTE,
  windowMs: 60_000
});

const sendSchema = z.object({
  userId: z.string().optional(),
  templateKey: z.string(),
  params: z.record(z.string(), z.string()).optional()
});

const optSchema = z.object({
  userId: z.string().optional(),
  channel: z.literal("sms"),
  phone: z.string().optional(),
  timezone: z.string().optional(),
  locale: z.string().optional(),
  source: z.string().optional()
});

router.use(authMiddleware, requireFlag("sms_concierge_v1"));
router.use(messagingLimiter);

function requireAuthorizedUserId(req: { user?: { sub?: string } }, requestedUserId?: string): string {
  const authenticatedUserId = req.user?.sub;
  if (!authenticatedUserId) {
    throw new SmsConciergeError("UNAUTHORIZED", "Authentication required", 401);
  }
  if (requestedUserId && requestedUserId !== authenticatedUserId) {
    throw new SmsConciergeError("FORBIDDEN", "Cannot act on another user", 403);
  }
  return authenticatedUserId;
}

router.post("/concierge/sms/send", async (req, res, next) => {
  try {
    const payload = sendSchema.parse(req.body);
    const userId = requireAuthorizedUserId(req, payload.userId);
    const result = await sendConciergeMessage({ ...payload, userId });
    if (result.kind === "sent") {
      res.json({ id: result.sid, channel: "sms" });
      return;
    }
    await enqueueSmsSendJob(getDefaultQueue(), { ...payload, userId }, result.delayMs);
    res.status(202).json({ queued: true, reason: result.reason });
  } catch (error) {
    if (error instanceof SmsConciergeError) {
      res.status(error.status).json({ error: error.code });
      return;
    }
    next(error);
  }
});

async function ensureContactRow(userId: string, phone?: string | null, timezone?: string | null, locale?: string | null) {
  const resolvedPhone =
    phone ??
    (
      await prisma.user.findUnique({
        where: { id: userId },
        select: { phoneNumber: true }
      })
    )?.phoneNumber;
  if (!resolvedPhone) {
    throw new SmsConciergeError("NO_CONTACT", "User must set an SMS phone number", 400);
  }

  const existing = await prisma.userContactPref.findUnique({ where: { userId } });
  if (existing) {
    return prisma.userContactPref.update({
      where: { userId },
      data: {
        e164: resolvedPhone,
        timezone: timezone ?? existing.timezone,
        locale: locale ?? existing.locale,
        smsOptIn: true
      }
    });
  }
  return prisma.userContactPref.create({
    data: {
      userId,
      e164: resolvedPhone,
      smsOptIn: true,
      timezone: timezone ?? null,
      locale: locale ?? null,
      preferredOrder: []
    }
  });
}

router.post("/concierge/optin", async (req, res, next) => {
  try {
    const payload = optSchema.parse(req.body);
    const userId = requireAuthorizedUserId(req, payload.userId);
    const contact = await ensureContactRow(userId, payload.phone, payload.timezone, payload.locale);
    await prisma.conciergeOptIn.upsert({
      where: { userId },
      update: {
        channel: payload.channel,
        status: "opted_in",
        locale: payload.locale ?? contact.locale,
        source: payload.source ?? "app",
        ts: new Date()
      },
      create: {
        userId,
        channel: payload.channel,
        status: "opted_in",
        locale: payload.locale ?? contact.locale,
        source: payload.source ?? "app"
      }
    });
    smsOptInCounter.add(1);
    res.json({ ok: true });
  } catch (error) {
    if (error instanceof SmsConciergeError) {
      res.status(error.status).json({ error: error.code });
      return;
    }
    next(error);
  }
});

router.post("/concierge/optout", async (req, res, next) => {
  try {
    const payload = optSchema.parse(req.body);
    const userId = requireAuthorizedUserId(req, payload.userId);
    await prisma.userContactPref.upsert({
      where: { userId },
      update: {
        smsOptIn: false,
        timezone: payload.timezone ?? undefined,
        locale: payload.locale ?? undefined
      },
      create: {
        userId,
        e164: payload.phone ?? null,
        smsOptIn: false,
        preferredOrder: [],
        timezone: payload.timezone ?? null,
        locale: payload.locale ?? null
      }
    });
    await prisma.conciergeOptIn.upsert({
      where: { userId },
      update: {
        channel: payload.channel,
        status: "opted_out",
        locale: payload.locale,
        source: payload.source ?? "app",
        ts: new Date()
      },
      create: {
        userId,
        channel: payload.channel,
        status: "opted_out",
        locale: payload.locale,
        source: payload.source ?? "app"
      }
    });
    smsOptOutCounter.add(1);
    res.json({ ok: true });
  } catch (error) {
    if (error instanceof SmsConciergeError) {
      res.status(error.status).json({ error: error.code });
      return;
    }
    next(error);
  }
});

export default router;
