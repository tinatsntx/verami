import { useCallback, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { geoCheck, type LaunchGateResponse } from "../../api/launch";
import { writeLaunchGateState } from "../../lib/launchGateStorage";
import { useAuthSession } from "../../hooks/useAuthSession";
import { WaitlistForm } from "./WaitlistForm";

type GeoPayload = {
  lat?: number | null;
  lng?: number | null;
  accuracyMeters?: number | null;
  zip?: string | null;
};

export function LaunchGatePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { session } = useAuthSession();
  const [zip, setZip] = useState("");
  const [status, setStatus] = useState<"idle" | "checking" | "error">("idle");
  const [decision, setDecision] = useState<LaunchGateResponse | null>(null);
  const [geoPayload, setGeoPayload] = useState<GeoPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const callbackUrl = useMemo(() => {
    const params = new URLSearchParams(location.search);
    const raw = params.get("callbackUrl");
    if (!raw) {
      return "/dashboard";
    }
    return raw.startsWith("/") ? raw : "/dashboard";
  }, [location.search]);

  const handleDecision = useCallback(
    (response: LaunchGateResponse) => {
      setDecision(response);
      writeLaunchGateState({
        mode: response.mode,
        allowed: response.allowed,
        checkedAt: Date.now(),
        userId: session?.user?.id ?? null,
        reasonCodes: response.reasonCodes,
        riskFlags: response.riskFlags,
      });
      if (response.mode === "IN_PILOT") {
        navigate(callbackUrl, { replace: true });
      }
    },
    [callbackUrl, navigate, session?.user?.id],
  );

  const runGeoCheck = useCallback(
    async (payload: GeoPayload) => {
      setStatus("checking");
      setError(null);
      try {
        const response = await geoCheck(payload);
        setGeoPayload(payload);
        handleDecision(response);
      } catch (err) {
        console.error("launch gate check failed", err);
        setError("We could not confirm your location. Please try again.");
        setStatus("error");
      } finally {
        setStatus("idle");
      }
    },
    [handleDecision],
  );

  const requestLocation = useCallback(() => {
    setError(null);
    if (!navigator.geolocation) {
      setError("Your browser does not support location access.");
      return;
    }
    setStatus("checking");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        void runGeoCheck({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracyMeters: position.coords.accuracy,
          zip: null,
        });
      },
      () => {
        setStatus("idle");
        setError("We could not read your location. Enter your ZIP code instead.");
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  }, [runGeoCheck]);

  const handleZipCheck = async () => {
    const trimmed = zip.trim();
    if (!trimmed) {
      setError("Enter a ZIP code to continue.");
      return;
    }
    await runGeoCheck({ zip: trimmed });
  };

  const showWaitlist = decision?.mode === "OUT_OF_PILOT";

  return (
    <main className="min-h-screen bg-[var(--verami-color-neutral-light)] px-4 py-10 sm:px-8">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 rounded-3xl bg-white p-8 shadow-xl sm:p-12">
        <div className="space-y-3">
          <span className="inline-flex items-center rounded-full border border-brand-200 bg-brand-100 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-brand-700">
            Verami Pilot
          </span>
          <h1 className="text-3xl font-semibold text-slate-900">We&apos;re live in Dallas-Fort Worth</h1>
          <p className="text-sm text-slate-600 sm:text-base">
            We&apos;re starting local to make sure matches are high-quality. Enable location to confirm you&apos;re in
            the pilot area, or enter your ZIP code to check.
          </p>
          <p className="text-xs text-slate-500">
            Using a VPN? That&apos;s okay — just enable location so we can place you correctly.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-[1.05fr_0.95fr]">
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-6">
            <h2 className="text-lg font-semibold text-slate-900">Confirm your location</h2>
            <button
              type="button"
              className="w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-70"
              onClick={requestLocation}
              disabled={status === "checking"}
            >
              {status === "checking" ? "Checking location..." : "Use my location"}
            </button>
            <div className="rounded-xl border border-white bg-white px-4 py-3 text-sm text-slate-600">
              We&apos;ll only use your location to confirm you&apos;re inside the Dallas-Fort Worth pilot region.
            </div>
          </section>

          <section className="space-y-4 rounded-2xl border border-slate-200 p-6">
            <h2 className="text-lg font-semibold text-slate-900">Enter your ZIP</h2>
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                type="text"
                inputMode="numeric"
                placeholder="ZIP code"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
                value={zip}
                onChange={(event) => setZip(event.target.value)}
              />
              <button
                type="button"
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-900 transition hover:border-brand-300 hover:bg-brand-50"
                onClick={() => void handleZipCheck()}
                disabled={status === "checking"}
              >
                Check ZIP
              </button>
            </div>
            <p className="text-xs text-slate-500">
              ZIP checks are approximate. For the best accuracy, use location services.
            </p>
          </section>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-600">
            {error}
          </div>
        )}

        {showWaitlist && (
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-6">
            <h2 className="text-lg font-semibold text-slate-900">Join the waitlist</h2>
            <p className="text-sm text-slate-600">
              We&apos;re not active in your area yet. Join the waitlist and we&apos;ll reach out when we expand.
            </p>
            <WaitlistForm
              source="app"
              zip={geoPayload?.zip ?? (zip.trim() || null)}
              lat={geoPayload?.lat ?? null}
              lng={geoPayload?.lng ?? null}
            />
          </div>
        )}
      </div>
    </main>
  );
}
