import { Router } from "express";
import { z } from "zod";

import { prisma } from "../db/prisma";
import { validate } from "../middleware/validate";
import { createPaypalSubscription, fetchPaypalSubscription, resolveAppUrl } from "../services/paypalClient.js";

const router = Router();

const createSchema = z.object({
  userId: z.string().uuid(),
});

router.post("/subscriptions", validate(createSchema), async (req, res) => {
  try {
    const { userId } = req.body as z.infer<typeof createSchema>;
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return res.status(404).json({ ok: false, error: "user_not_found" });
    }

    const planId = process.env.PAYPAL_PLAN_ID_VERAMI_MONTHLY;
    if (!planId) {
      return res.status(500).json({ ok: false, error: "plan_not_configured" });
    }

    const response = await createPaypalSubscription({
      planId,
      userId,
      returnUrl: resolveAppUrl("/subscribe/success"),
      cancelUrl: resolveAppUrl("/subscribe/cancel"),
    });

    const approveUrl = response.links?.find((link) => link.rel === "approve")?.href;
    if (!approveUrl) {
      return res.status(502).json({ ok: false, error: "approve_url_missing" });
    }

    res.json({ ok: true, approveUrl });
  } catch (error: any) {
    console.error("[paypal] create subscription error:", error?.message || error);
    res.status(500).json({ ok: false, error: "create_subscription_failed" });
  }
});

router.get("/subscriptions/:id", async (req, res) => {
  try {
    const subscriptionId = req.params.id;
    if (!subscriptionId) {
      return res.status(400).json({ ok: false, error: "missing_subscription_id" });
    }
    const details = await fetchPaypalSubscription(subscriptionId);
    if (!details.custom_id) {
      return res.status(400).json({ ok: false, error: "missing_custom_id" });
    }
    const user = await prisma.user.findUnique({ where: { id: details.custom_id } });
    if (!user) {
      return res.status(404).json({ ok: false, error: "user_not_found" });
    }

    await prisma.paypalSubscription.upsert({
      where: { subscriptionId },
      create: {
        userId: user.id,
        subscriptionId,
        payerId: details.subscriber?.payer_id ?? null,
        status: details.status,
        planId: details.plan_id,
        raw: details as any,
      },
      update: {
        payerId: details.subscriber?.payer_id ?? null,
        status: details.status,
        planId: details.plan_id,
        raw: details as any,
      },
    });

    await prisma.user.update({
      where: { id: user.id },
      data: {
        paypalSubscriptionId: subscriptionId,
        paypalPayerId: details.subscriber?.payer_id ?? null,
        planStatus: "active_trial",
      },
    });

    res.json({
      ok: true,
      subscription: {
        id: details.id,
        status: details.status,
        planId: details.plan_id,
        payerId: details.subscriber?.payer_id ?? null,
      },
    });
  } catch (error: any) {
    console.error("[paypal] subscription lookup error:", error?.message || error);
    res.status(500).json({ ok: false, error: "subscription_lookup_failed" });
  }
});

export { router };
