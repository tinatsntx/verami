import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import {
  fetchPaypalSubscriptionStatus,
  type MembershipStatus,
  type PaypalSubscription,
} from "../../api/paypal";
import { MemberJourneyCard } from "../../components/member/MemberJourneyCard";
import { buildStaticMemberJourney } from "../../lib/memberJourney";

type LoadState = "idle" | "loading" | "error" | "done";

const statusCopy: Record<MembershipStatus, { title: string; body: string }> = {
  active_trial: {
    title: "Trial active",
    body: "Your PayPal subscription is live and your free trial is running.",
  },
  active_paid: {
    title: "Membership active",
    body: "Billing succeeded on PayPal. Enjoy concierge access.",
  },
  past_due: {
    title: "Payment issue",
    body: "PayPal reported a billing problem. Update the funding source and retry.",
  },
  canceled: {
    title: "Subscription canceled",
    body: "This PayPal subscription is canceled. Restart anytime.",
  },
  inactive: {
    title: "Subscription pending",
    body: "We have not activated this subscription yet. Give it a moment and refresh.",
  },
};

export function SubscribeSuccessPage() {
  const [searchParams] = useSearchParams();
  const subscriptionId = (searchParams.get("subscription_id") || searchParams.get("subscriptionId") || "").trim();
  const [subscription, setSubscription] = useState<PaypalSubscription | null>(null);
  const [state, setState] = useState<LoadState>("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      if (!subscriptionId) {
        setError("Missing subscription_id from PayPal. Please start checkout again.");
        setState("error");
        return;
      }
      setState("loading");
      setError(null);
      try {
        const result = await fetchPaypalSubscriptionStatus(subscriptionId);
        setSubscription(result);
        setState("done");
      } catch (err) {
        console.error("Failed to load PayPal subscription", err);
        setError("We could not confirm your PayPal subscription. Please retry in a moment.");
        setState("error");
      }
    };
    void load();
  }, [subscriptionId]);

  const status = useMemo(() => {
    const key: MembershipStatus = subscription?.planStatus ?? "inactive";
    return statusCopy[key];
  }, [subscription]);

  const nextBilling = useMemo(() => {
    if (!subscription?.nextBillingTime) return null;
    const parsed = new Date(subscription.nextBillingTime);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toLocaleString();
  }, [subscription]);
  const journeyModel = useMemo(
    () =>
      buildStaticMemberJourney({
        title: "Member journey",
        summary:
          "Membership and payments belong near the planning stage. Billing approval should route you back into matches and real plans, not into a dead end.",
        currentStepId: "plans",
        completedStepIds: ["join", "verify", "profile", "matches"],
        attentionStepIds: ["plans"],
        nextAction: {
          label: "Check payment lane",
          detail: "Confirm the lane that is now active on your account, then head back to matches.",
          href: "/dashboard/payments",
        },
      }),
    [],
  );

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-10">
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-brand-600">Membership</p>
        <h1 className="text-3xl font-bold text-slate-900">PayPal approval complete</h1>
        <p className="mt-2 text-base text-slate-600">
          We{"'"}re syncing your PayPal subscription and applying the lane to your account. You can return to payments
          for status or jump straight back into curated matches.
        </p>
      </header>

      <MemberJourneyCard model={journeyModel} compact />

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <p className="font-semibold">Almost there</p>
          <p className="mt-1">{error}</p>
        </div>
      ) : null}

      {state === "loading" ? (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700 shadow-sm">
          Checking your PayPal subscription...
        </div>
      ) : null}

      {subscription ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 shadow-sm">
          <p className="text-sm font-semibold text-emerald-900">{status.title}</p>
          <p className="text-sm text-emerald-900">{status.body}</p>
          <p className="mt-2 text-xs text-emerald-900">
            Paid lanes affect speed and concierge priority. They do not replace verification or safety tools.
          </p>
          <dl className="mt-3 space-y-1 text-xs text-emerald-900">
            <div className="flex gap-2">
              <dt className="font-semibold">PayPal status</dt>
              <dd className="uppercase tracking-wide">{subscription.status}</dd>
            </div>
            {nextBilling ? (
              <div className="flex gap-2">
                <dt className="font-semibold">Next billing</dt>
                <dd>{nextBilling}</dd>
              </div>
            ) : null}
          </dl>
        </div>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row">
        <Link
          to="/dashboard/payments"
          className="inline-flex flex-1 items-center justify-center rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-slate-800"
        >
          Open payment status
        </Link>
        <Link
          to="/results"
          className="inline-flex flex-1 items-center justify-center rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 shadow-sm hover:bg-slate-50"
        >
          See curated matches
        </Link>
      </div>
    </div>
  );
}
