import { useLocation, useNavigate } from "react-router-dom";

import { launchCopy } from "../../content/launchCopy";

export function LaunchGuardPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const callbackUrl = params.get("callbackUrl");

  const goToLaunchGate = () => {
    if (callbackUrl && callbackUrl.startsWith("/")) {
      navigate(`/launch-gate?callbackUrl=${encodeURIComponent(callbackUrl)}`, { replace: true });
      return;
    }
    navigate("/launch-gate", { replace: true });
  };

  return (
    <main className="min-h-screen bg-[var(--verami-color-neutral-light)] px-4 py-10 sm:px-8">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 rounded-3xl bg-white p-8 shadow-xl sm:p-12">
        <h1 className="text-3xl font-semibold text-slate-900">{launchCopy.guard.title}</h1>
        <p className="text-sm text-slate-600 sm:text-base">{launchCopy.guard.body}</p>
        <button
          type="button"
          className="w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-brand-700"
          onClick={goToLaunchGate}
        >
          {launchCopy.guard.primaryCta}
        </button>
        <button
          type="button"
          className="w-fit text-sm font-semibold text-slate-600 underline"
          onClick={() => navigate("/waitlist")}
        >
          {launchCopy.guard.secondaryCta}
        </button>
      </div>
    </main>
  );
}
