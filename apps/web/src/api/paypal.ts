import { HttpError, getJSON, postJSON } from "./http";
import { readErrorEnvelope } from "./errorEnvelope";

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
  try {
    const response = await postJSON<CreateSubscriptionResponse>("/api/paypal/subscriptions", { userId });
    if (!response.ok || !response.approveUrl || !response.subscriptionId) {
      throw new Error(response.error ?? "Unable to start PayPal subscription");
    }
    return { approveUrl: response.approveUrl, subscriptionId: response.subscriptionId };
  } catch (error) {
    if (error instanceof HttpError) {
      const envelope = await readErrorEnvelope(error);
      if (envelope?.details?.reason === "step_up_verification_required") {
        throw new Error("Complete selfie verification to continue with PayPal.");
      }
      if (envelope?.details?.reason === "additional_verification_required") {
        throw new Error("Additional verification is required before starting PayPal.");
      }
      throw new Error(envelope?.message ?? `HTTP ${error.response.status}`);
    }
    throw error;
  }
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
  try {
    const response = await getJSON<MembershipStatusResponse>(`/api/paypal/subscriptions/user/${userId}`);
    if (!response.ok || !response.membership) {
      throw new Error(response.error ?? "Unable to load membership status");
    }
    return response.membership;
  } catch (error) {
    if (error instanceof HttpError) {
      const envelope = await readErrorEnvelope(error);
      throw new Error(envelope?.message ?? `HTTP ${error.response.status}`);
    }
    throw error;
  }
}
