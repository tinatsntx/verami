import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { fetchMembershipStatus, type MembershipStatus } from "../../api/paypal";
import { MembershipActions } from "../../components/MembershipActions";
import { useSession } from "../../hooks/useSession";

const statusCopy: Record<MembershipStatus, { title: string; body: string; tone: "ok" | "warn" }> = {
  active_trial: {
    title: "Trial active",
    body: "Your PayPal subscription is live and the free trial is running.",
    tone: "ok",
  },
  active_paid: {
    title: "Membership active",
    body: "Billing is current on PayPal. Concierge is unlocked.",
    tone: "ok",
  },
  past_due: {
    title: "Payment issue",
    body: "PayPal reported a billing problem. Update the funding source and retry.",
    tone: "warn",
  },
  canceled: {
    title: "Canceled",
    body: "This PayPal subscription is canceled. Restart anytime.",
    tone: "warn",
  },
  inactive: {
    title: "Not subscribed",
    body: "Start your free trial to unlock concierge.",
    tone: "warn",
  },
};

export function MembershipPage() {
  const { session } = useSession();
  const userId = session?.user?.id ?? null;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [membership, setMembership] = useState<{
    planStatus: MembershipStatus;
    subscription: {
      id: string;
      status: string;
      planId: string | null;
      payerId: string | null;
      nextBillingTime: string | null;
    } | null;
  } | null>(null);

  useEffect(() => {
    const load = async () => {
      if (!userId) {
        setMembership(null);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const result = await fetchMembershipStatus(userId);
        setMembership(result ?? null);
      } catch (err) {
        console.error("membership status error", err);
        setError(err instanceof Error ? err.message : "We could not load your membership. Please refresh.");
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [userId]);

  const planStatus: MembershipStatus = membership?.planStatus ?? "inactive";
  const status = useMemo(() => statusCopy[planStatus], [planStatus]);
  const nextBillingText = useMemo(() => {
    const ts = membership?.subscription?.nextBillingTime;
    if (!ts) return null;
    const parsed = new Date(ts);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toLocaleString();
  }, [membership]);

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-10">
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-brand-600">Membership</p>
        <h1 className="text-3xl font-bold text-slate-900">Duet Concierge plan</h1>
        <p className="mt-2 text-base text-slate-600">
          Start your 7-day free trial. Billing runs through PayPal—cards never touch our servers. Need help?{" "}
          <a
            href="mailto:support@verami.app"
            className="font-semibold text-brand-600 underline-offset-2 hover:underline"
          >
            support@verami.app
          </a>
          .
        </p>
      </header>
      <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-slate-900">Status</p>
            <p className="text-sm text-slate-600">{status.body}</p>
          </div>
          <span
            className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${
              status.tone === "ok"
                ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200"
                : "bg-amber-50 text-amber-800 ring-1 ring-amber-200"
            }`}
          >
            {status.title}
          </span>
        </div>
        {nextBillingText ? (
          <p className="text-xs text-slate-500">Next billing: {nextBillingText}</p>
        ) : null}
        {membership?.subscription ? (
          <p className="text-xs text-slate-500">
            PayPal subscription ID: <span className="font-mono">{membership.subscription.id}</span>
          </p>
        ) : null}
        {error ? (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>
        ) : null}
        {loading ? <p className="text-sm text-slate-500">Refreshing status…</p> : null}
        <div className="text-xs text-slate-500">
          Manage or cancel directly in PayPal:{" "}
          <a
            href="https://www.paypal.com/myaccount/autopay/"
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-brand-600 underline-offset-2 hover:underline"
          >
            paypal.com/myaccount/autopay
          </a>
        </div>
      </div>
      <MembershipActions />
      <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
        <p className="mb-2">
          Ready to dive back into the product? The concierge is a tap away.
        </p>
        <Link
          to="/concierge"
          className="inline-flex rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-slate-800"
        >
          Return to concierge
        </Link>
      </div>
    </div>
  );
}
