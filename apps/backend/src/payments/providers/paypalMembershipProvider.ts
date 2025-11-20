import type { MembershipProvider } from "@duet/shared";

export const paypalMembershipProvider: MembershipProvider = {
  async createSubscriptionForUser() {
    throw new Error("PayPal membership provider not implemented");
  },
  async cancelSubscription() {
    throw new Error("PayPal membership provider not implemented");
  },
};
