import type { Request, Response } from "express";

import { prisma } from "../db/prisma";
import { verifyPaypalWebhookSignature } from "../services/paypalClient.js";
import { applyMembershipStatus } from "../services/membershipService";
import { deriveMembershipFromPaypalEvent } from "../services/paypalSubscriptionService.js";

export async function paypalWebhookHandler(req: Request, res: Response) {
  try {
    const rawBody =
      req.body instanceof Buffer
        ? req.body.toString("utf8")
        : typeof req.body === "string"
          ? req.body
          : JSON.stringify(req.body);
    const event = JSON.parse(rawBody);
    const headers = req.headers;
    const verified = await verifyPaypalWebhookSignature({
      transmissionId: String(headers["paypal-transmission-id"] || ""),
      transmissionTime: String(headers["paypal-transmission-time"] || ""),
      certUrl: String(headers["paypal-cert-url"] || ""),
      authAlgo: String(headers["paypal-auth-algo"] || ""),
      transmissionSig: String(headers["paypal-transmission-sig"] || ""),
      webhookId: process.env.PAYPAL_WEBHOOK_ID || "",
      eventBody: event,
    });
    if (!verified) {
      return res.status(400).json({ ok: false, error: "invalid_signature" });
    }

    const existing = await prisma.paypalEvent.findUnique({ where: { id: event.id } }).catch(() => null);
    if (existing?.processed) {
      return res.json({ ok: true, duplicate: true });
    }
    if (!existing) {
      await prisma.paypalEvent.create({
        data: {
          id: event.id,
          eventType: event.event_type ?? null,
          summary: event.summary ?? null,
          payload: event,
        },
      });
    }

    const handled = await handlePaypalEvent(event).catch((error) => {
      console.error("[paypal] webhook processing error:", error?.message || error);
      return false;
    });

    await prisma.paypalEvent.update({
      where: { id: event.id },
      data: { processed: handled },
    });

    res.json({ ok: true, handled });
  } catch (error: any) {
    console.error("[paypal] webhook error:", error?.message || error);
    res.status(500).json({ ok: false, error: "webhook_failed" });
  }
}

async function handlePaypalEvent(event: any): Promise<boolean> {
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

  const user = await prisma.user.findUnique({ where: { id: userId } });

  if (!user) {
    return false;
  }

  await applyMembershipStatus(user.id, statusUpdate.planStatus, {
    paypalSubscriptionId: subscriptionId,
    paypalPayerId: resource?.subscriber?.payer_id ?? user.paypalPayerId ?? null,
  });

  return true;
}
