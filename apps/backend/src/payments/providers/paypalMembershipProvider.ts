import type { MembershipProvider } from "@duet/shared";

import { createPaypalSubscription, resolveAppUrl } from "../../services/paypalClient.js";

export const paypalMembershipProvider: MembershipProvider = {
  async createSubscriptionForUser(userId: string) {
    const planId =
      process.env.PAYPAL_PLAN_ID_VERAMI_MONTHLY ??
      process.env.PAYPAL_PLAN_ID_VERAMI_MEMBERSHIP ??
      process.env.PAYPAL_PLAN_ID;
    if (!planId) {
      throw new Error("PayPal plan not configured");
    }
    const response = await createPaypalSubscription({
      planId,
      userId,
      returnUrl: resolveAppUrl("/subscribe/success"),
      cancelUrl: resolveAppUrl("/subscribe/cancel"),
    });
    const approveUrl = response.links?.find((link) => link.rel === "approve")?.href;
    if (!approveUrl) {
      throw new Error("Missing PayPal approval URL");
    }
    return { approveUrl };
  },
  async cancelSubscription() {
    throw new Error("Use PayPal to cancel subscriptions directly");
  },
};
