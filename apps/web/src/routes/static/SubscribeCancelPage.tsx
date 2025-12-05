import { Link } from "react-router-dom";

export function SubscribeCancelPage() {
  return (
    <div className="mx-auto max-w-xl space-y-6 px-4 py-10">
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-brand-600">Membership</p>
        <h1 className="text-3xl font-bold text-slate-900">Checkout canceled</h1>
        <p className="mt-2 text-base text-slate-600">
          No charges were made. Restart whenever you{"'"}re ready—we{"'"}ll take you back to PayPal to approve the plan.
        </p>
      </header>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Link
          to="/membership"
          className="inline-flex flex-1 items-center justify-center rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-500"
        >
          Restart checkout
        </Link>
        <Link
          to="/concierge"
          className="inline-flex flex-1 items-center justify-center rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 shadow-sm hover:bg-slate-50"
        >
          Back to concierge
        </Link>
      </div>
    </div>
  );
}
