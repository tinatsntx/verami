import { Link } from "react-router-dom";

import { MembershipActions } from "../../components/MembershipActions";

export function MembershipPage() {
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
