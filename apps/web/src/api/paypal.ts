import { HttpError, getJSON, postJSON } from "./http";
import { readErrorEnvelope } from "./errorEnvelope";

export type MembershipStatus = "inactive" | "active_trial" | "active_paid" | "past_due" | "canceled";
export type MembershipTier = "FREE" | "FOUNDING_VERIFIED" | "VERIFIED";
export type MembershipCheckoutTier = Exclude<MembershipTier, "FREE">;
export type MembershipSource = "PAYPAL" | "FOUNDING" | "REFERRAL";

export type PaypalSubscription = {
  id: string;
  status: string;
  planId: string | null;
  payerId: string | null;
  nextBillingTime: string | null;
  planStatus: MembershipStatus;
  tier?: MembershipTier;
  membershipSource?: MembershipSource | null;
};

type CreateSubscriptionResponse = {
  ok: boolean;
  approveUrl?: string;
  subscriptionId?: string;
  tier?: MembershipCheckoutTier;
  foundingSeatsRemaining?: number | null;
  foundingSeatCap?: number | null;
  error?: string;
};

type SubscriptionLookupResponse = {
  ok: boolean;
  subscription?: PaypalSubscription;
  error?: string;
};

type MembershipStatusResponse = {
  ok: boolean;
  membership?: {
    planStatus: MembershipStatus;
    tier?: MembershipTier;
    membershipSource?: MembershipSource | null;
    subscription: Omit<PaypalSubscription, "planStatus"> | null;
  };
  error?: string;
};

export type MembershipPlanAvailability = {
  tier: MembershipTier;
  priceUsd: number;
  trialDays?: number;
  seatCap?: number | null;
  seatsUsed?: number;
  seatsRemaining?: number | null;
  available: boolean;
  configured?: boolean;
};

type MembershipPlansResponse = {
  ok: boolean;
  freeCore: MembershipPlanAvailability;
  tiers: MembershipPlanAvailability[];
  defaultTier: MembershipCheckoutTier;
};

const PAYPAL_REASON_MESSAGES: Record<string, string> = {
  step_up_verification_required: "Complete selfie verification to continue with PayPal.",
  additional_verification_required: "Additional verification is required before starting PayPal.",
  plan_not_configured: "Membership checkout is being configured. Please try again shortly.",
  founding_plan_not_configured: "Founding Verified is being configured. Please choose Verified for now.",
  invalid_founding_plan_id: "Founding Verified plan is misconfigured. Please contact support.",
  founding_sold_out: "Founding Verified seats are full. Standard Verified is still available.",
  create_subscription_failed: "PayPal is temporarily unavailable. Please try again.",
  membership_status_failed: "We couldn't refresh your membership status right now. Please try again.",
  invalid_plan_id: "Membership plan is misconfigured. Please contact support.",
};

const resolvePaypalApiMessage = (status: number, envelope: Awaited<ReturnType<typeof readErrorEnvelope>>): string => {
  const reason =
    (typeof envelope?.details?.reason === "string" && envelope.details.reason.trim().toLowerCase()) ||
    (typeof envelope?.code === "string" && envelope.code.trim().toLowerCase()) ||
    "";
  if (reason && PAYPAL_REASON_MESSAGES[reason]) {
    return PAYPAL_REASON_MESSAGES[reason];
  }
  if (typeof envelope?.message === "string" && envelope.message.trim().length > 0) {
    return envelope.message;
  }
  return `HTTP ${status}`;
};

export async function startPaypalSubscription(
  userId: string,
  tier?: MembershipCheckoutTier,
): Promise<{ approveUrl: string; subscriptionId: string; tier?: MembershipCheckoutTier }> {
  try {
    const response = await postJSON<CreateSubscriptionResponse>("/api/paypal/subscriptions", {
      userId,
      ...(tier ? { tier } : {}),
    });
    if (!response.ok || !response.approveUrl || !response.subscriptionId) {
      throw new Error(response.error ?? "Unable to start PayPal subscription");
    }
    return { approveUrl: response.approveUrl, subscriptionId: response.subscriptionId, tier: response.tier };
  } catch (error) {
    if (error instanceof HttpError) {
      const envelope = await readErrorEnvelope(error);
      throw new Error(resolvePaypalApiMessage(error.response.status, envelope));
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
      throw new Error(resolvePaypalApiMessage(error.response.status, envelope));
    }
    throw error;
  }
}

export async function fetchMembershipPlans(): Promise<MembershipPlansResponse> {
  try {
    return await getJSON<MembershipPlansResponse>("/api/paypal/plans");
  } catch (error) {
    if (error instanceof HttpError) {
      const envelope = await readErrorEnvelope(error);
      throw new Error(resolvePaypalApiMessage(error.response.status, envelope));
    }
    throw error;
  }
}
