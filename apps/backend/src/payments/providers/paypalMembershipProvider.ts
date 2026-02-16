import type { MembershipProvider } from "@duet/shared";

import { createPaypalSubscription, resolveAppUrl } from "../../services/paypalClient.js";
import { isPayPalPlanId, resolveVerifiedPlanId } from "../../services/membershipTier";

export const paypalMembershipProvider: MembershipProvider = {
  async createSubscriptionForUser(userId: string) {
    const planId = resolveVerifiedPlanId();
    if (!planId) {
      throw new Error("PayPal plan not configured");
    }
    if (!isPayPalPlanId(planId)) {
      throw new Error("PayPal plan ID is invalid");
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
