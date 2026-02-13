import { useMemo } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { launchCopy } from "../../content/launchCopy";
import { WaitlistForm } from "./WaitlistForm";

export function WaitlistPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const params = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const source = params.get("source") === "landing" ? "landing" : "app";

  return (
    <main className="min-h-screen bg-[var(--verami-color-neutral-light)] px-4 py-10 sm:px-8">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 rounded-3xl bg-white p-8 shadow-xl sm:p-12">
        <div className="space-y-3">
          <h1 className="text-3xl font-semibold text-slate-900">{launchCopy.waitlist.header.title}</h1>
          <p className="text-sm text-slate-600 sm:text-base">{launchCopy.waitlist.header.subhead}</p>
          <button
            type="button"
            className="w-fit text-sm font-semibold text-slate-600 underline"
            onClick={() => navigate("/launch-gate")}
          >
            {launchCopy.waitlist.success.secondaryCta}
          </button>
        </div>

        <WaitlistForm source={source} />
      </div>
    </main>
  );
}
