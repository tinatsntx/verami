import { TRIAL_DAYS } from "@duet/shared";
import { Router } from "express";
import { prisma } from "../db/prisma";
import {
  createPaypalPlan,
  createPaypalProduct,
  createPaypalSubscription,
  fetchPaypalSubscription,
  resolveAppUrl,
} from "../services/paypalClient.js";
import { applyMembershipStatus, normalizeMembershipStatus } from "../services/membershipService";
import { deriveMembershipFromPaypalDetail } from "../services/paypalSubscriptionService.js";

const router = Router();
const MEMBERSHIP_PRICE_USD = "19";

router.post("/create-plan", async (_req, res) => {
  if (process.env.NODE_ENV === "production") {
    return res.status(403).json({ ok: false, error: "disabled_in_production" });
  }
  try {
    const product = await createPaypalProduct({
      name: "Verami Membership",
      description: "Monthly membership with concierge access",
    });

    const plan = await createPaypalPlan({
      product_id: product.id,
      name: "Verami Monthly Plan",
      description: `Verami concierge plan with ${TRIAL_DAYS}-day trial`,
      billing_cycles: [
        {
          frequency: { interval_unit: "DAY", interval_count: TRIAL_DAYS },
          tenure_type: "TRIAL",
          sequence: 1,
          total_cycles: 1,
          pricing_scheme: { fixed_price: { value: "0", currency_code: "USD" } },
        },
        {
          frequency: { interval_unit: "MONTH", interval_count: 1 },
          tenure_type: "REGULAR",
          sequence: 2,
          total_cycles: 0,
          pricing_scheme: { fixed_price: { value: MEMBERSHIP_PRICE_USD, currency_code: "USD" } },
        },
      ],
      payment_preferences: {
        auto_bill_outstanding: true,
        setup_fee_failure_action: "CONTINUE",
        payment_failure_threshold: 1,
      },
      taxes: { percentage: "0", inclusive: false },
    });

    res.json({
      ok: true,
      productId: product.id,
      planId: plan.id,
      status: plan.status,
      hint: "Set PAYPAL_PLAN_ID_VERAMI_MONTHLY to the planId value.",
    });
  } catch (error: any) {
    console.error("[paypal] create plan error:", error?.message || error);
    res.status(500).json({ ok: false, error: "create_plan_failed" });
  }
});

const resolvePlanId = () =>
  process.env.PAYPAL_PLAN_ID_VERAMI_MONTHLY ?? process.env.PAYPAL_PLAN_ID_VERAMI_MEMBERSHIP ?? null;

router.post("/subscriptions", async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return res.status(404).json({ ok: false, error: "user_not_found" });
    }

    const planId = resolvePlanId();
    if (!planId) {
      return res.status(500).json({ ok: false, error: "plan_not_configured" });
    }

    const response = await createPaypalSubscription({
      planId,
      userId,
      returnUrl: resolveAppUrl("/subscribe/success"),
      cancelUrl: resolveAppUrl("/subscribe/cancel"),
    });

    if (!response?.id) {
      return res.status(502).json({ ok: false, error: "subscription_id_missing" });
    }

    const approveUrl = response.links?.find((link) => link.rel === "approve")?.href;
    if (!approveUrl) {
      return res.status(502).json({ ok: false, error: "approve_url_missing" });
    }

    await prisma.paypalSubscription.upsert({
      where: { subscriptionId: response.id },
      create: {
        userId,
        subscriptionId: response.id,
        payerId: null,
        status: response.status ?? "APPROVAL_PENDING",
        planId,
        nextBillingTime: null,
        raw: response as any,
      },
      update: {
        status: response.status ?? "APPROVAL_PENDING",
        planId,
        raw: response as any,
      },
    });

    res.json({ ok: true, approveUrl, subscriptionId: response.id });
  } catch (error: any) {
    console.error("[paypal] create subscription error:", error?.message || error);
    res.status(500).json({ ok: false, error: "create_subscription_failed" });
  }
});

router.get("/subscriptions/:id", async (req, res) => {
  try {
    const authUserId = req.user?.id;
    if (!authUserId) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }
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
    if (user.id !== authUserId) {
      return res.status(403).json({ ok: false, error: "forbidden" });
    }

    const membership = deriveMembershipFromPaypalDetail(details);

    await prisma.paypalSubscription.upsert({
      where: { subscriptionId },
      create: {
        userId: user.id,
        subscriptionId,
        payerId: details.subscriber?.payer_id ?? null,
        status: details.status,
        planId: details.plan_id,
        nextBillingTime: membership.nextBillingTime,
        raw: details as any,
      },
      update: {
        payerId: details.subscriber?.payer_id ?? null,
        status: details.status,
        planId: details.plan_id,
        nextBillingTime: membership.nextBillingTime,
        raw: details as any,
      },
    });

    await applyMembershipStatus(user.id, membership.planStatus, {
      paypalSubscriptionId: subscriptionId,
      paypalPayerId: details.subscriber?.payer_id ?? null,
    });

    console.info("[paypal] subscription lookup", {
      subscriptionId,
      userId: user.id,
      planStatus: membership.planStatus,
      nextBillingTime: membership.nextBillingTime ?? null,
    });

    res.json({
      ok: true,
      subscription: {
        id: details.id,
        status: details.status,
        planId: details.plan_id,
        payerId: details.subscriber?.payer_id ?? null,
        nextBillingTime: membership.nextBillingTime ? membership.nextBillingTime.toISOString() : null,
        planStatus: membership.planStatus,
      },
    });
  } catch (error: any) {
    console.error("[paypal] subscription lookup error:", error?.message || error);
    res.status(500).json({ ok: false, error: "subscription_lookup_failed" });
  }
});

router.get("/subscriptions/user/:userId", async (req, res) => {
  const authUserId = req.user?.id;
  if (!authUserId) {
    return res.status(401).json({ ok: false, error: "unauthorized" });
  }
  try {
    const user = await prisma.user.findUnique({ where: { id: authUserId } });
    if (!user) {
      return res.status(404).json({ ok: false, error: "user_not_found" });
    }

    const subscriptionId = user.paypalSubscriptionId;
    let subscriptionPayload: {
      id: string;
      status: string | null;
      planId: string | null;
      payerId: string | null;
      nextBillingTime: Date | string | null;
    } | null = null;

    if (subscriptionId) {
      const existing = await prisma.paypalSubscription.findUnique({ where: { subscriptionId } });
      if (existing) {
        subscriptionPayload = {
          id: existing.subscriptionId,
          status: existing.status,
          planId: existing.planId ?? null,
          payerId: existing.payerId ?? null,
          nextBillingTime: existing.nextBillingTime ?? null,
        };
      }
    }
    let planStatus = normalizeMembershipStatus(user.planStatus);

    if (subscriptionId) {
      try {
        const details = await fetchPaypalSubscription(subscriptionId);
        const membership = deriveMembershipFromPaypalDetail(details);

        await prisma.paypalSubscription.upsert({
          where: { subscriptionId },
          create: {
            userId: user.id,
            subscriptionId,
            payerId: details.subscriber?.payer_id ?? null,
            status: details.status,
            planId: details.plan_id,
            nextBillingTime: membership.nextBillingTime,
            raw: details as any,
          },
          update: {
            payerId: details.subscriber?.payer_id ?? null,
            status: details.status,
            planId: details.plan_id,
            nextBillingTime: membership.nextBillingTime,
            raw: details as any,
          },
        });

        await applyMembershipStatus(user.id, membership.planStatus, {
          paypalSubscriptionId: subscriptionId,
          paypalPayerId: details.subscriber?.payer_id ?? null,
        });

        planStatus = membership.planStatus;
        subscriptionPayload = {
          id: subscriptionId,
          payerId: details.subscriber?.payer_id ?? null,
          status: details.status,
          planId: details.plan_id ?? null,
          nextBillingTime: membership.nextBillingTime ?? null,
        };
      } catch (lookupError: any) {
        console.warn("[paypal] membership status refresh failed:", lookupError?.message || lookupError);
      }
    }

    const subscription = subscriptionPayload
      ? {
          id: subscriptionPayload.id,
          status: subscriptionPayload.status ?? "",
          planId: subscriptionPayload.planId ?? null,
          payerId: subscriptionPayload.payerId ?? null,
          nextBillingTime: subscriptionPayload.nextBillingTime
            ? new Date(subscriptionPayload.nextBillingTime).toISOString()
            : null,
        }
      : null;

    res.json({
      ok: true,
      membership: {
        planStatus,
        subscription,
      },
    });
  } catch (error: any) {
    console.error("[paypal] membership status error:", error?.message || error);
    res.status(500).json({ ok: false, error: "membership_status_failed" });
  }
});

export { router };
