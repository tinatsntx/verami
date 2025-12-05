import { getJSON, postJSON } from "./http";

export type MembershipStatus = "inactive" | "active_trial" | "active_paid" | "past_due" | "canceled";

export type PaypalSubscription = {
  id: string;
  status: string;
  planId: string | null;
  payerId: string | null;
  nextBillingTime: string | null;
  planStatus: MembershipStatus;
};

type CreateSubscriptionResponse = {
  ok: boolean;
  approveUrl?: string;
  subscriptionId?: string;
  error?: string;
};

type SubscriptionLookupResponse = {
  ok: boolean;
  subscription?: PaypalSubscription;
  error?: string;
};

export async function startPaypalSubscription(userId: string): Promise<{ approveUrl: string; subscriptionId: string }> {
  const response = await postJSON<CreateSubscriptionResponse>("/api/paypal/subscriptions", { userId });
  if (!response.ok || !response.approveUrl || !response.subscriptionId) {
    throw new Error(response.error ?? "Unable to start PayPal subscription");
  }
  return { approveUrl: response.approveUrl, subscriptionId: response.subscriptionId };
}

export async function fetchPaypalSubscriptionStatus(subscriptionId: string): Promise<PaypalSubscription> {
  const response = await getJSON<SubscriptionLookupResponse>(`/api/paypal/subscriptions/${subscriptionId}`);
  if (!response.ok || !response.subscription) {
    throw new Error(response.error ?? "Unable to load subscription");
  }
  return response.subscription;
}

type MembershipStatusResponse = {
  ok: boolean;
  membership?: {
    planStatus: MembershipStatus;
    subscription: Omit<PaypalSubscription, "planStatus"> | null;
  };
  error?: string;
};

export async function fetchMembershipStatus(userId: string): Promise<MembershipStatusResponse["membership"]> {
  const response = await getJSON<MembershipStatusResponse>(`/api/paypal/subscriptions/user/${userId}`);
  if (!response.ok || !response.membership) {
    throw new Error(response.error ?? "Unable to load membership status");
  }
  return response.membership;
}
