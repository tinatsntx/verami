import { Router } from "express";
import { TRIAL_DAYS } from "@duet/shared";

import { prisma } from "../db/prisma";
import { asyncHandler } from "../middleware/errors";
import { paymentsProvider } from "../config/payments.js";
import { getOptionalEnv } from "../shared/env";
import { getStripeClient, hasStripeConfig } from "../shared/stripe";

const router = Router();

const DEFAULT_WIZARD_BASE = "http://127.0.0.1:5173";

function resolveWizardBaseUrl(): string {
  const frontendOrigin =
    process.env.FRONTEND_ORIGIN
      ?.split(",")
      .map((origin) => origin.trim())
      .find((origin) => origin.length > 0) ?? null;
  const candidates = [
    process.env.WIZARD_BASE_URL,
    process.env.WEB_APP_URL,
    process.env.CLIENT_ORIGIN,
    frontendOrigin,
  ];
  for (const raw of candidates) {
    if (typeof raw !== "string") {
      continue;
    }
    const trimmed = raw.trim();
    if (!trimmed) {
      continue;
    }
    const normalized = trimmed.replace(/\/+$/, "");
    if (normalized.length) {
      return normalized;
    }
  }
  return DEFAULT_WIZARD_BASE;
}

function buildWizardUrl(path: string): string {
  const base = resolveWizardBaseUrl();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${base}${normalizedPath}`;
}

const stripeEnabled = paymentsProvider === "stripe" && hasStripeConfig();

function requireStripe(res: any) {
  if (!stripeEnabled) {
    res.status(503).json({ ok: false, error: "stripe_disabled" });
    return null;
  }
  try {
    return getStripeClient();
  } catch (error: any) {
    res.status(503).json({ ok: false, error: "stripe_disabled" });
    return null;
  }
}

function requireMembershipPriceId(): string {
  const priceId =
    getOptionalEnv("STRIPE_VERAMI_MONTHLY_PRICE_ID") ?? getOptionalEnv("STRIPE_PRICE_MONTHLY");
  if (!priceId) {
    throw new Error("Missing STRIPE_VERAMI_MONTHLY_PRICE_ID or STRIPE_PRICE_MONTHLY");
  }
  return priceId;
}

async function ensureStripeCustomerId(
  userId: string,
  currentCustomerId: string | null | undefined,
  email?: string | null,
): Promise<string> {
  if (currentCustomerId) {
    return currentCustomerId;
  }
  const stripe = getStripeClient();
  const customer = await stripe.customers.create({
    email: email ?? undefined,
    metadata: { userId },
  });
  await prisma.user.update({
    where: { id: userId },
    data: { stripeCustomerId: customer.id },
  });
  return customer.id;
}

router.post("/setup-intent", asyncHandler(async (req, res) => {
  try {
    const stripe = requireStripe(res);
    if (!stripe) return;
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, stripeCustomerId: true },
    });
    if (!user) {
      return res.status(404).json({ ok: false, error: "user_not_found" });
    }
    const customerId = await ensureStripeCustomerId(user.id, user.stripeCustomerId, user.email);
    const setupIntent = await stripe.setupIntents.create({
      customer: customerId,
      usage: "off_session",
      automatic_payment_methods: { enabled: true },
      metadata: { userId },
    });
    return res.json({ ok: true, client_secret: setupIntent.client_secret });
  } catch (error: any) {
    console.error("[stripe] setup intent error:", error?.message || error);
    res.status(500).json({ ok: false, error: "setup_intent_failed" });
  }
}));

router.post("/checkout-session", asyncHandler(async (req, res) => {
  try {
    const stripe = requireStripe(res);
    if (!stripe) return;
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, stripeCustomerId: true },
    });
    if (!user) {
      return res.status(404).json({ ok: false, error: "user_not_found" });
    }

    const priceId = requireMembershipPriceId();
    const customerId = await ensureStripeCustomerId(user.id, user.stripeCustomerId, user.email);
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: customerId,
      line_items: [
        {
          price: priceId,
          quantity: 1,
        },
      ],
      subscription_data: {
        trial_period_days: TRIAL_DAYS,
        metadata: { userId },
      },
      success_url: buildWizardUrl("/membership?state=success"),
      cancel_url: buildWizardUrl("/membership?state=cancel"),
      metadata: { userId, intent: "membership_checkout" },
    });
    if (!session?.url) {
      return res.status(502).json({ ok: false, error: "checkout_failed" });
    }
    return res.json({ ok: true, url: session.url });
  } catch (err: any) {
    console.error("stripe checkout session error", err?.message || err);
    return res.status(500).json({ ok: false, error: "stripe_checkout_failed" });
  }
}));

router.post("/portal-session", asyncHandler(async (req, res) => {
  try {
    const stripe = requireStripe(res);
    if (!stripe) return;
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, stripeCustomerId: true },
    });
    if (!user) {
      return res.status(404).json({ ok: false, error: "user_not_found" });
    }
    if (!user.stripeCustomerId) {
      return res.status(400).json({ ok: false, error: "no_stripe_customer" });
    }
    const session = await stripe.billingPortal.sessions.create({
      customer: user.stripeCustomerId,
      return_url: buildWizardUrl("/membership?state=manage"),
    });
    if (!session?.url) {
      return res.status(502).json({ ok: false, error: "portal_failed" });
    }
    return res.json({ ok: true, url: session.url });
  } catch (err: any) {
    console.error("stripe portal session error", err?.message || err);
    return res.status(500).json({ ok: false, error: "stripe_portal_failed" });
  }
}));

export { router };
