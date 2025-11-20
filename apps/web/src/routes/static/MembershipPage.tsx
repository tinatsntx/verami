import { Link, useSearchParams } from "react-router-dom";

import { MembershipActions } from "../../components/MembershipActions";

const stateMessages: Record<string, { title: string; body: string; tone: "success" | "warning" }> = {
  success: {
    title: "Membership activated",
    body: "You're all set. Stripe just confirmed your $19/mo plan—check email for the receipt.",
    tone: "success",
  },
  cancel: {
    title: "Checkout canceled",
    body: "No worries—pick up where you left off anytime.",
    tone: "warning",
  },
  manage: {
    title: "Portal closed",
    body: "Any changes you made in Stripe are reflected automatically here.",
    tone: "success",
  },
};

export function MembershipPage() {
  const [searchParams] = useSearchParams();
  const state = searchParams.get("state") ?? "";
  const status = stateMessages[state];

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-10">
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-brand-600">Membership</p>
        <h1 className="text-3xl font-bold text-slate-900">Duet Concierge plan</h1>
        <p className="mt-2 text-base text-slate-600">
          Hosted billing only—Stripe handles cards, trials, and invoices. Need help?{" "}
          <a
            href="mailto:support@verami.app"
            className="font-semibold text-brand-600 underline-offset-2 hover:underline"
          >
            support@verami.app
          </a>
          .
        </p>
      </header>
      {status ? (
        <div
          role="status"
          className={`rounded-lg border px-4 py-3 text-sm ${
            status.tone === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-amber-200 bg-amber-50 text-amber-900"
          }`}
        >
          <p className="font-semibold">{status.title}</p>
          <p>{status.body}</p>
        </div>
      ) : null}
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
