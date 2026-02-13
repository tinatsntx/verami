import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { geoCheck, type LaunchGeoInput } from "../../api/launch";
import { launchCopy } from "../../content/launchCopy";
import { useAuthSession } from "../../hooks/useAuthSession";
import { writeLaunchGateState } from "../../lib/launchGateStorage";

type GateView = "loading" | "eligible" | "ineligible" | "error";
type RunCheckOptions = { requestPreciseLocation?: boolean; zip?: string | null };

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
  const [lastReasonCodes, setLastReasonCodes] = useState<string[]>([]);
  const [zipInput, setZipInput] = useState("");
  const [zipError, setZipError] = useState<string | null>(null);
  const [isZipChecking, setIsZipChecking] = useState(false);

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
      const normalizedZip = options.zip?.trim() ?? "";
      let geoInput: LaunchGeoInput = normalizedZip ? { zip: normalizedZip } : {};
      if (options.requestPreciseLocation !== false) {
        const preciseLocation = await requestPreciseLocation();
        if (preciseLocation?.lat != null && preciseLocation.lng != null) {
          geoInput = { ...geoInput, ...preciseLocation };
        }
      }

      const decision = await geoCheck(geoInput);
      setLastReasonCodes(decision.reasonCodes ?? []);
      writeLaunchGateState({
        mode: decision.mode,
        allowed: decision.allowed && decision.mode === "IN_PILOT",
        checkedAt: Date.now(),
        userId: session?.user?.id ?? null,
        reasonCodes: decision.reasonCodes,
        riskFlags: decision.riskFlags,
      });
      if (decision.allowed && decision.mode === "IN_PILOT") {
        setZipError(null);
        setView("eligible");
        return;
      }
      setView("ineligible");
    } catch {
      setLastReasonCodes([]);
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

  const handleZipCheck = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = zipInput.trim();
    if (!/^\d{5}$/.test(trimmed)) {
      setZipError("Enter a valid 5-digit ZIP code.");
      return;
    }
    setZipError(null);
    setIsZipChecking(true);
    try {
      await runCheck({ requestPreciseLocation: false, zip: trimmed });
    } finally {
      setIsZipChecking(false);
    }
  }, [runCheck, zipInput]);

  const showZipFallback = useMemo(() => (
    view === "ineligible" && (
      lastReasonCodes.includes("NO_GEO_PERMISSION")
      || lastReasonCodes.includes("IP_OUT_OF_PILOT_COARSE")
      || lastReasonCodes.includes("IP_INSUFFICIENT")
      || lastReasonCodes.includes("ZIP_OUT_OF_PILOT_COARSE")
    )
  ), [lastReasonCodes, view]);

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
            {showZipFallback && (
              <form className="grid gap-2 rounded-xl border border-slate-200 p-4" onSubmit={handleZipCheck}>
                <label className="text-sm font-medium text-slate-700" htmlFor="launch-gate-zip">
                  Use ZIP instead
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    id="launch-gate-zip"
                    inputMode="numeric"
                    autoComplete="postal-code"
                    maxLength={5}
                    value={zipInput}
                    onChange={(event) => setZipInput(event.target.value.replace(/\D/g, "").slice(0, 5))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none ring-brand-300 focus:ring"
                    placeholder="75201"
                  />
                  <button
                    type="submit"
                    className="rounded-lg border border-brand-600 px-4 py-2 text-sm font-semibold text-brand-700 transition hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-60"
                    disabled={isZipChecking}
                  >
                    {isZipChecking ? "Checking..." : "Check ZIP"}
                  </button>
                </div>
                {zipError && <p className="text-xs text-rose-600">{zipError}</p>}
              </form>
            )}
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
