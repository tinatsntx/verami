import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { geoCheck, type LaunchGeoInput } from "../../api/launch";
import { launchCopy } from "../../content/launchCopy";
import { useAuthSession } from "../../hooks/useAuthSession";
import { writeLaunchGateState } from "../../lib/launchGateStorage";

type GateView = "loading" | "eligible" | "ineligible" | "error";
type RunCheckOptions = { requestPreciseLocation?: boolean };

const GEOLOCATION_TIMEOUT_MS = 12000;
const GEOLOCATION_MAX_AGE_MS = 30000;

const requestPreciseLocation = (): Promise<LaunchGeoInput | null> => {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (!("geolocation" in navigator)) return Promise.resolve(null);

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracyMeters: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null,
        });
      },
      () => {
        resolve(null);
      },
      {
        enableHighAccuracy: true,
        timeout: GEOLOCATION_TIMEOUT_MS,
        maximumAge: GEOLOCATION_MAX_AGE_MS,
      },
    );
  });
};

export function LaunchGatePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { session } = useAuthSession();
  const [view, setView] = useState<GateView>("loading");

  const callbackUrl = useMemo(() => {
    const params = new URLSearchParams(location.search);
    const fromQuery = params.get("callbackUrl");
    if (fromQuery && fromQuery.startsWith("/")) {
      return fromQuery;
    }
    return "/intake/account";
  }, [location.search]);

  const runCheck = useCallback(async (options: RunCheckOptions = {}) => {
    setView("loading");
    try {
      let geoInput: LaunchGeoInput = {};
      if (options.requestPreciseLocation !== false) {
        const preciseLocation = await requestPreciseLocation();
        if (preciseLocation?.lat != null && preciseLocation.lng != null) {
          geoInput = preciseLocation;
        }
      }

      const decision = await geoCheck(geoInput);
      writeLaunchGateState({
        mode: decision.mode,
        allowed: decision.allowed && decision.mode === "IN_PILOT",
        checkedAt: Date.now(),
        userId: session?.user?.id ?? null,
        reasonCodes: decision.reasonCodes,
        riskFlags: decision.riskFlags,
      });
      if (decision.allowed && decision.mode === "IN_PILOT") {
        setView("eligible");
        return;
      }
      setView("ineligible");
    } catch {
      setView("error");
    }
  }, [session?.user?.id]);

  useEffect(() => {
    void runCheck({ requestPreciseLocation: true });
  }, [runCheck]);

  const handleContinue = useCallback(() => {
    if (session?.user?.id) {
      navigate(callbackUrl, { replace: true });
      return;
    }
    navigate(`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`, { replace: true });
  }, [callbackUrl, navigate, session?.user?.id]);

  return (
    <main className="min-h-screen bg-[var(--verami-color-neutral-light)] px-4 py-10 sm:px-8">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 rounded-3xl bg-white p-8 shadow-xl sm:p-12">
        {view === "loading" && (
          <>
            <h1 className="text-3xl font-semibold text-slate-900">{launchCopy.launchGate.loading.title}</h1>
            <p className="text-sm text-slate-600 sm:text-base">{launchCopy.launchGate.loading.body}</p>
            <p className="text-xs text-slate-500">{launchCopy.launchGate.loading.helper}</p>
          </>
        )}

        {view === "eligible" && (
          <>
            <span className="inline-flex w-fit items-center rounded-full border border-brand-200 bg-brand-100 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-brand-700">
              {launchCopy.launchGate.eligible.badge}
            </span>
            <h1 className="text-3xl font-semibold text-slate-900">{launchCopy.launchGate.eligible.title}</h1>
            <p className="text-sm text-slate-600 sm:text-base">{launchCopy.launchGate.eligible.body}</p>
            <button
              type="button"
              className="w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-brand-700"
              onClick={handleContinue}
            >
              {launchCopy.launchGate.eligible.primaryCta}
            </button>
            <button
              type="button"
              className="w-fit text-sm font-semibold text-slate-600 underline"
              onClick={() => navigate("/waitlist")}
            >
              {launchCopy.launchGate.eligible.secondaryLink}
            </button>
          </>
        )}

        {view === "ineligible" && (
          <>
            <h1 className="text-3xl font-semibold text-slate-900">{launchCopy.launchGate.ineligible.title}</h1>
            <p className="text-sm text-slate-600 sm:text-base">{launchCopy.launchGate.ineligible.body}</p>
            <button
              type="button"
              className="w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-brand-700"
              onClick={() => navigate("/waitlist")}
            >
              {launchCopy.launchGate.ineligible.primaryCta}
            </button>
            <button
              type="button"
              className="w-fit text-sm font-semibold text-slate-600 underline"
              onClick={() => void runCheck({ requestPreciseLocation: true })}
            >
              {launchCopy.launchGate.ineligible.secondaryCta}
            </button>
            <p className="text-xs text-slate-500">{launchCopy.launchGate.ineligible.reassurance}</p>
          </>
        )}

        {view === "error" && (
          <>
            <h1 className="text-3xl font-semibold text-slate-900">{launchCopy.launchGate.error.title}</h1>
            <p className="text-sm text-slate-600 sm:text-base">{launchCopy.launchGate.error.body}</p>
            <button
              type="button"
              className="w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-brand-700"
              onClick={() => void runCheck({ requestPreciseLocation: true })}
            >
              {launchCopy.launchGate.error.primaryCta}
            </button>
            <button
              type="button"
              className="w-fit text-sm font-semibold text-slate-600 underline"
              onClick={() => navigate("/waitlist")}
            >
              {launchCopy.launchGate.error.secondaryCta}
            </button>
          </>
        )}
      </div>
    </main>
  );
}
