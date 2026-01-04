import { useMemo } from "react";
import { useLocation } from "react-router-dom";

import { WaitlistForm } from "./WaitlistForm";

export function WaitlistPage() {
  const location = useLocation();
  const params = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const source = params.get("source") === "landing" ? "landing" : "app";

  return (
    <main className="min-h-screen bg-[var(--verami-color-neutral-light)] px-4 py-10 sm:px-8">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 rounded-3xl bg-white p-8 shadow-xl sm:p-12">
        <div className="space-y-3">
          <span className="inline-flex items-center rounded-full border border-brand-200 bg-brand-100 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-brand-700">
            Verami Pilot
          </span>
          <h1 className="text-3xl font-semibold text-slate-900">We&apos;re live in Dallas-Fort Worth</h1>
          <p className="text-sm text-slate-600 sm:text-base">
            We&apos;re starting local to make sure matches are high-quality. Join the waitlist and we&apos;ll notify you
            when Verami opens in your area.
          </p>
        </div>

        <WaitlistForm source={source} />
      </div>
    </main>
  );
}
