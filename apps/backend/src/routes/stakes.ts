import { Router } from "express";
import { z } from "zod";

import { prisma } from "../db/prisma";
import { DEFAULTS } from "../config/defaults.js";
import { validate } from "../middleware/validate";
import { stripe } from "../shared/stripe";
import { ensureStripeCustomer } from "../services/stripeCustomerService.js";
import { mapPaymentIntentStatus, upsertStakeIntent, updateStakeIntentStatus } from "../services/stakeService.js";

const router = Router();

const holdSchema = z.object({
  userId: z.string().uuid(),
  dateId: z.string().uuid().optional(),
});

const intentIdSchema = z.object({
  paymentIntentId: z.string().min(1),
});

router.post("/hold", validate(holdSchema), async (req, res) => {
  try {
    const { userId, dateId } = req.body as z.infer<typeof holdSchema>;
    const user = await prisma.user.findUnique({
      where: { id: userId },
    });
    if (!user) {
      return res.status(404).json({ ok: false, error: "user_not_found" });
    }
    if (!user.stripeDefaultPaymentMethodId) {
      return res.status(400).json({ ok: false, error: "no_saved_card" });
    }
    const customerId = await ensureStripeCustomer(user);

    const amount = DEFAULTS.stakeCents;
    const paymentIntent = await stripe.paymentIntents.create({
      amount,
      currency: "usd",
      customer: customerId,
      payment_method: user.stripeDefaultPaymentMethodId,
      confirm: true,
      capture_method: "manual",
      setup_future_usage: "off_session",
      automatic_payment_methods: { enabled: true },
      metadata: {
        kind: "date_stake",
        userId,
        dateId: dateId ?? "",
      },
    });

    await upsertStakeIntent({
      userId,
      dateId,
      paymentIntent,
      amountCents: amount,
      currency: "usd",
    });

    res.json({
      ok: true,
      paymentIntentId: paymentIntent.id,
      status: paymentIntent.status,
    });
  } catch (error: any) {
    console.error("[stakes] hold error:", error?.message || error);
    res.status(400).json({ ok: false, error: error?.message ?? "hold_failed" });
  }
});

router.post("/capture", validate(intentIdSchema), async (req, res) => {
  try {
    const { paymentIntentId } = req.body as z.infer<typeof intentIdSchema>;
    const captured = await stripe.paymentIntents.capture(paymentIntentId);
    await updateStakeIntentStatus(paymentIntentId, mapPaymentIntentStatus(captured.status));
    res.json({ ok: true, status: captured.status });
  } catch (error: any) {
    console.error("[stakes] capture error:", error?.message || error);
    res.status(400).json({ ok: false, error: error?.message ?? "capture_failed" });
  }
});

router.post("/release", validate(intentIdSchema), async (req, res) => {
  try {
    const { paymentIntentId } = req.body as z.infer<typeof intentIdSchema>;
    const canceled = await stripe.paymentIntents.cancel(paymentIntentId);
    await updateStakeIntentStatus(paymentIntentId, mapPaymentIntentStatus(canceled.status));
    res.json({ ok: true, status: canceled.status });
  } catch (error: any) {
    console.error("[stakes] release error:", error?.message || error);
    res.status(400).json({ ok: false, error: error?.message ?? "release_failed" });
  }
});

export { router };
