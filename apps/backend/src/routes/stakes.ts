import { Router } from "express";
import Stripe from "stripe";

import { DEFAULTS } from "../config/defaults.js";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || "", { apiVersion: "2023-10-16" });

export const router = Router();

router.post("/dates/:id/stake:hold", async (req, res) => {
  const amount = DEFAULTS.stakeCents;
  const { customer } = req.body || {};
  try {
    const pi = await stripe.paymentIntents.create({
      amount,
      currency: "usd",
      customer,
      capture_method: "manual",
      confirmation_method: "automatic",
      confirm: true,
    });
    res.json({ ok: true, payment_intent: pi.id, amount });
  } catch (e: any) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

router.post("/dates/:id/stake:release", async (req, res) => {
  const { payment_intent } = req.body || {};
  try {
    const canceled = await stripe.paymentIntents.cancel(payment_intent);
    res.json({ ok: true, canceled });
  } catch (e: any) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

router.post("/dates/:id/stake:donate", async (req, res) => {
  const { payment_intent } = req.body || {};
  // For MVP: capture and later route proceeds to your platform/charity balance manually
  try {
    const captured = await stripe.paymentIntents.capture(payment_intent);
    res.json({ ok: true, captured });
  } catch (e: any) {
    res.status(400).json({ ok: false, error: e.message });
  }
});