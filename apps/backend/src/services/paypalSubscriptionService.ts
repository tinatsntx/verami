import type { PaypalBillingInfo, PaypalSubscriptionDetail } from "./paypalClient.js";
import type { MembershipStatus } from "./membershipService";

function parseNextBillingTime(value?: string | null): Date | null {
  if (typeof value !== "string" || !value.trim()) {
    return null;
  }
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? null : new Date(timestamp);
}

function isTrialActive(billingInfo?: PaypalBillingInfo): boolean {
  if (billingInfo?.cycle_executions && billingInfo.cycle_executions.length > 0) {
    return billingInfo.cycle_executions.some(
      (cycle) => cycle?.tenure_type === "TRIAL" && Number(cycle?.cycles_remaining ?? 0) > 0,
    );
  }
  if (billingInfo && !billingInfo.last_payment) {
    return true;
  }
  return false;
}

export function mapPaypalSubscriptionToMembership(
  status?: string | null,
  billingInfo?: PaypalBillingInfo,
): { planStatus: MembershipStatus; nextBillingTime: Date | null } {
  const normalized = typeof status === "string" ? status.toUpperCase() : "";
  const trialActive = isTrialActive(billingInfo);
  const nextBillingTime = parseNextBillingTime(billingInfo?.next_billing_time);

  switch (normalized) {
    case "ACTIVE":
      return { planStatus: trialActive ? "active_trial" : "active_paid", nextBillingTime };
    case "APPROVAL_PENDING":
    case "APPROVED":
      return { planStatus: "inactive", nextBillingTime };
    case "SUSPENDED":
      return { planStatus: "past_due", nextBillingTime };
    case "CANCELLED":
    case "EXPIRED":
      return { planStatus: "canceled", nextBillingTime: null };
    default:
      return { planStatus: trialActive ? "active_trial" : "inactive", nextBillingTime };
  }
}

export function deriveMembershipFromPaypalDetail(
  detail: PaypalSubscriptionDetail,
): { planStatus: MembershipStatus; nextBillingTime: Date | null } {
  return mapPaypalSubscriptionToMembership(detail.status, detail.billing_info);
}

export function deriveMembershipFromPaypalEvent(
  eventType: string,
  resource: { status?: string | null; billing_info?: PaypalBillingInfo },
): { planStatus: MembershipStatus; nextBillingTime: Date | null } {
  const base = mapPaypalSubscriptionToMembership(resource?.status, resource?.billing_info);
  const normalizedEvent = eventType.toUpperCase();

  switch (normalizedEvent) {
    case "PAYMENT.SALE.DENIED":
    case "BILLING.SUBSCRIPTION.SUSPENDED":
    case "BILLING.SUBSCRIPTION.PAYMENT.FAILED":
      return { ...base, planStatus: "past_due" };
    case "BILLING.SUBSCRIPTION.CANCELLED":
      return { ...base, planStatus: "canceled", nextBillingTime: null };
    case "PAYMENT.SALE.COMPLETED":
    case "BILLING.SUBSCRIPTION.RE-ACTIVATED":
    case "BILLING.SUBSCRIPTION.ACTIVATED":
    case "BILLING.SUBSCRIPTION.PAYMENT.COMPLETED":
      return { ...base, planStatus: base.planStatus === "inactive" ? "active_paid" : base.planStatus };
    default:
      return base;
  }
}
