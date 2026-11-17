import crypto from "node:crypto";
import type { Request, Response } from "express";
import { z } from "zod";
import type { Prisma } from "../prismaClient";

import { prisma } from "../db/prisma";
import { verifyPaypalWebhookSignature } from "../services/paypalClient.js";
import { applyMembershipStatus } from "../services/membershipService";
import { resolveMembershipSourceFromPlan } from "../services/membershipTier";
import { deriveMembershipFromPaypalEvent } from "../services/paypalSubscriptionService.js";

const paypalEventSchema = z
  .object({
    id: z.string().min(1),
    event_type: z.string().min(1),
    resource: z.record(z.any()).optional(),
  })
  .passthrough();

const ACCOUNT_NOT_FOUND = "account_not_found";

export async function paypalWebhookHandler(req: Request, res: Response) {
  try {
    const rawBody =
      req.body instanceof Buffer
        ? req.body.toString("utf8")
        : typeof req.body === "string"
          ? req.body
          : JSON.stringify(req.body ?? {});

    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(rawBody || "{}");
    } catch {
      return res.status(400).json({ ok: false, error: "invalid_json" });
    }

    const parsed = paypalEventSchema.safeParse(parsedBody);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: "invalid_payload" });
    }

    const event = parsed.data;
    const payload = parsedBody as Prisma.InputJsonObject;
    const eventId = event.id.trim();
    const payloadHash = crypto.createHash("sha256").update(rawBody, "utf8").digest("hex");

    if (!eventId) {
      return res.status(400).json({ ok: false, error: "missing_event_id" });
    }

    const existing = await prisma.paypalWebhookEvent.findUnique({ where: { eventId } }).catch(() => null);
    if (existing?.processedAt) {
      return res.json({ ok: true, duplicate: true });
    }

    const headers = req.headers;
    const webhookId = process.env.PAYPAL_WEBHOOK_ID || "";
    if (!webhookId) {
      return res.status(500).json({ ok: false, error: "missing_webhook_id" });
    }
    const verified = await verifyPaypalWebhookSignature({
      transmissionId: String(headers["paypal-transmission-id"] || ""),
      transmissionTime: String(headers["paypal-transmission-time"] || ""),
      certUrl: String(headers["paypal-cert-url"] || ""),
      authAlgo: String(headers["paypal-auth-algo"] || ""),
      transmissionSig: String(headers["paypal-transmission-sig"] || ""),
      webhookId,
      eventBody: payload,
    });
    if (!verified) {
      await prisma.paypalWebhookEvent.upsert({
        where: { eventId },
        create: {
          eventId,
          eventType: event?.event_type ?? null,
          payloadHash,
          error: "invalid_signature",
          payload,
        },
        update: {
          payloadHash,
          error: "invalid_signature",
          payload,
        },
      });
      return res.status(400).json({ ok: false, error: "invalid_signature" });
    }

    let handled = false;
    let errorMessage: string | null = null;
    // An event for an account that no longer exists is acknowledged; its payload can carry
    // the payer's name and email, so only the id, type and hash are kept for idempotency.
    let storedPayload: Prisma.InputJsonObject = payload;
    try {
      const outcome = await handlePaypalEvent(event);
      if (outcome === ACCOUNT_NOT_FOUND) {
        handled = true;
        storedPayload = { redacted: ACCOUNT_NOT_FOUND };
      } else {
        handled = outcome;
      }
    } catch (error: any) {
      errorMessage = error?.message || String(error);
      console.error("[paypal] webhook processing error:", errorMessage);
    }

    await prisma.paypalWebhookEvent.upsert({
      where: { eventId },
      create: {
        eventId,
        eventType: event?.event_type ?? null,
        payloadHash,
        processedAt: handled ? new Date() : null,
        error: handled ? null : errorMessage,
        payload: storedPayload,
      },
      update: {
        eventType: event?.event_type ?? null,
        payloadHash,
        processedAt: handled ? new Date() : null,
        error: handled ? null : errorMessage,
        payload: storedPayload,
      },
    });

    res.json({ ok: true, handled, duplicate: false });
  } catch (error: any) {
    console.error("[paypal] webhook error:", error?.message || error);
    res.status(500).json({ ok: false, error: "webhook_failed" });
  }
}

async function handlePaypalEvent(event: any): Promise<boolean | typeof ACCOUNT_NOT_FOUND> {
  const eventType = String(event?.event_type || "");
  const resource = event?.resource || {};
  const subscriptionId = resource?.id || resource?.billing_agreement_id;
  if (!subscriptionId) {
    return false;
  }

  const normalizedEventType = eventType.toUpperCase();
  const isSubscriptionEvent =
    normalizedEventType.includes("SUBSCRIPTION") || normalizedEventType.startsWith("PAYMENT.SALE");
  if (!isSubscriptionEvent) {
    return false;
  }

  const statusUpdate = deriveMembershipFromPaypalEvent(eventType, resource);

  const existingSubscription = await prisma.paypalSubscription.findUnique({ where: { subscriptionId } }).catch(() => null);
  const userId = typeof resource?.custom_id === "string" && resource.custom_id.length ? resource.custom_id : existingSubscription?.userId;
  if (!userId) {
    return false;
  }

  // Looked up before the upsert, which would otherwise fail on the foreign key. Nothing is
  // cancelled here: other environments can share the PayPal app.
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) {
    console.warn(JSON.stringify({ event: "paypal.webhook.account_not_found", eventType, subscriptionId }));
    return ACCOUNT_NOT_FOUND;
  }

  const payerId = resource?.subscriber?.payer_id ?? existingSubscription?.payerId ?? null;
  const planId = resource?.plan_id ?? existingSubscription?.planId ?? null;
  const nextBillingTime = statusUpdate.nextBillingTime ?? existingSubscription?.nextBillingTime ?? null;

  await prisma.paypalSubscription.upsert({
    where: { subscriptionId },
    create: {
      userId,
      subscriptionId,
      payerId,
      status: resource?.status ?? eventType,
      planId,
      nextBillingTime,
      raw: resource,
    },
    update: {
      status: resource?.status ?? eventType,
      payerId,
      planId,
      nextBillingTime,
      raw: resource,
    },
  });

  await applyMembershipStatus(user.id, statusUpdate.planStatus, {
    paypalSubscriptionId: subscriptionId,
    paypalPayerId: resource?.subscriber?.payer_id ?? user.paypalPayerId ?? null,
    membershipSource: resolveMembershipSourceFromPlan(planId, statusUpdate.planStatus),
  });

  console.info("[paypal:webhook] subscription update", {
    eventType,
    subscriptionId,
    userId,
    planStatus: statusUpdate.planStatus,
    nextBillingTime: statusUpdate.nextBillingTime ?? null,
  });

  return true;
}
