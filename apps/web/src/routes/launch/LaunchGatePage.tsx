import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { geoCheck, type LaunchGateResponse } from "../../api/launch";
import { writeLaunchGateState } from "../../lib/launchGateStorage";
import { useAuthSession } from "../../hooks/useAuthSession";
import { WaitlistForm } from "./WaitlistForm";
import { buildLaunchGateNextPath, getGateHintMessage, getLaunchGateVariant } from "./launchGateUtils";

type GeoPayload = {
  lat?: number | null;
  lng?: number | null;
  accuracyMeters?: number | null;
  zip?: string | null;
};

type GateState = "idle" | "requesting_geo" | "checking" | "in_pilot" | "out_of_pilot" | "need_zip" | "error";

const DEBUG = false;

export function LaunchGatePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { session } = useAuthSession();
  const [zip, setZip] = useState("");
  const [gateState, setGateState] = useState<GateState>("idle");
  const [geoPayload, setGeoPayload] = useState<GeoPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [showZip, setShowZip] = useState(false);

  const params = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const src = params.get("src");
  const gateHint = params.get("gate");
  const callbackUrl = params.get("callbackUrl");
  const variant = useMemo(() => getLaunchGateVariant(src), [src]);
  const gateHintMessage = useMemo(() => getGateHintMessage(gateHint), [gateHint]);
  const nextPath = useMemo(
    () => buildLaunchGateNextPath({ src, callbackUrl }),
    [src, callbackUrl],
  );

  const track = useCallback((event: string, payload?: Record<string, unknown>) => {
    const tracker = (
      window as typeof window & {
        veramiTrack?: (event: string, payload?: Record<string, unknown>) => void;
      }
    ).veramiTrack;
    if (typeof tracker === "function") {
      tracker(event, payload ?? {});
      return;
    }
    if (DEBUG) {
      console.debug("[launch-gate]", event, payload ?? {});
    }
  }, []);

  useEffect(() => {
    track("launch_gate_view", { src, gate: gateHint });
  }, [gateHint, src, track]);

  const proceedToNextStep = useCallback(() => {
    track("launch_gate_continue_to_intake", { src });
    navigate(nextPath, { replace: true });
  }, [navigate, nextPath, src, track]);

  const handleDecision = useCallback(
    (response: LaunchGateResponse, payload: GeoPayload) => {
      setGeoPayload(payload);
      writeLaunchGateState({
        mode: response.mode,
        allowed: response.allowed,
        checkedAt: Date.now(),
        userId: session?.user?.id ?? null,
        reasonCodes: response.reasonCodes,
        riskFlags: response.riskFlags,
      });
      track("launch_gate_geo_result", {
        mode: response.mode,
        reasonCodes: response.reasonCodes,
        riskFlags: response.riskFlags,
        src,
      });

      if (response.allowed && response.mode === "IN_PILOT") {
        setGateState("in_pilot");
        proceedToNextStep();
        return;
      }

      if (response.mode === "OUT_OF_PILOT") {
        setGateState("out_of_pilot");
        return;
      }

      setGateState("need_zip");
      setShowZip(true);
      setInfo("No worries - enter your ZIP to check availability.");
    },
    [proceedToNextStep, session?.user?.id, src, track],
  );

  const runGeoCheck = useCallback(
    async (payload: GeoPayload) => {
      setGateState("checking");
      setError(null);
      setInfo(null);
      try {
        const response = await geoCheck(payload);
        handleDecision(response, payload);
      } catch (err) {
        console.error("launch gate check failed", err);
        setError("We could not confirm your location. Please try again.");
        setGateState("error");
      }
    },
    [handleDecision],
  );

  const requestLocation = useCallback(() => {
    setError(null);
    setInfo(null);
    if (!navigator.geolocation) {
      setGateState("need_zip");
      setShowZip(true);
      setInfo("Location is not available. Enter your ZIP to continue.");
      return;
    }
    setGateState("requesting_geo");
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
        setGateState("need_zip");
        setShowZip(true);
        setInfo("No worries - enter your ZIP to check availability.");
      },
      { enableHighAccuracy: false, timeout: 6000, maximumAge: 0 },
    );
  }, [runGeoCheck]);

  const handleZipCheck = useCallback(async () => {
    const trimmed = zip.trim();
    if (!/^[0-9]{5}$/.test(trimmed)) {
      setError("Enter a valid 5-digit ZIP code.");
      return;
    }
    setShowZip(true);
    await runGeoCheck({ zip: trimmed });
  }, [runGeoCheck, zip]);

  const isLandingVariant = variant === "landing";
  const isBusy = gateState === "checking" || gateState === "requesting_geo";
  const showWaitlist = gateState === "out_of_pilot";
  const showZipSection = showZip || gateState === "need_zip";

  const resolvedZip = useMemo(() => {
    if (geoPayload?.zip) {
      return geoPayload.zip;
    }
    const trimmed = zip.trim();
    return trimmed ? trimmed : null;
  }, [geoPayload?.zip, zip]);

  const title = isLandingVariant ? "Welcome - we're live in Dallas-Fort Worth" : "Confirm your area";
  const bodyCopy = isLandingVariant
    ? "We're starting local to keep match quality high. To confirm you're in our pilot area, we'll need your location (or a ZIP)."
    : "We're currently live in Dallas-Fort Worth. Confirm your location to get started, or enter your ZIP to check availability.";

  return (
    <main className="min-h-screen bg-[var(--verami-color-neutral-light)] px-4 py-10 sm:px-8">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 rounded-3xl bg-white p-8 shadow-xl sm:p-12">
        <div className="space-y-3">
          <span className="inline-flex items-center rounded-full border border-brand-200 bg-brand-100 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-brand-700">
            Verami Pilot
          </span>
          <h1 className="text-3xl font-semibold text-slate-900">{title}</h1>
          <p className="text-sm text-slate-600 sm:text-base">{bodyCopy}</p>
          {gateHintMessage && (
            <div className="rounded-xl border border-brand-100 bg-brand-50 px-4 py-3 text-sm text-brand-700">
              {gateHintMessage}
            </div>
          )}
          {isLandingVariant && (
            <p className="text-xs text-slate-500">
              If you already shared your location on the homepage, you may need to approve it again here.
            </p>
          )}
        </div>

        <div className="grid gap-6 lg:grid-cols-[1.05fr_0.95fr]">
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-6">
            <h2 className="text-lg font-semibold text-slate-900">Confirm your location</h2>
            <button
              type="button"
              className="w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-70"
              onClick={requestLocation}
              disabled={isBusy}
            >
              {isBusy ? "Checking location..." : isLandingVariant ? "Continue (use my location)" : "Use my location"}
            </button>
            <button
              type="button"
              className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900 transition hover:border-brand-300 hover:bg-brand-50"
              onClick={() => {
                setShowZip(true);
                setGateState("need_zip");
                setError(null);
                setInfo(null);
              }}
              disabled={isBusy}
            >
              Use ZIP instead
            </button>
            <div className="rounded-xl border border-white bg-white px-4 py-3 text-sm text-slate-600">
              We will only use your location to confirm you are inside the Dallas-Fort Worth pilot region.
            </div>
            <p className="text-xs text-slate-500">Using a VPN? That is okay - location helps us place you correctly.</p>
          </section>

          {showZipSection && (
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
                  disabled={isBusy}
                >
                  Check ZIP
                </button>
              </div>
              <p className="text-xs text-slate-500">
                ZIP checks are approximate. For the best accuracy, use location services.
              </p>
            </section>
          )}
        </div>

        {info && (
          <div className="rounded-xl border border-brand-100 bg-brand-50 px-4 py-3 text-sm text-brand-700">
            {info}
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-600">
            {error}
          </div>
        )}

        {showWaitlist && (
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-6">
            <h2 className="text-lg font-semibold text-slate-900">Not live in your area yet</h2>
            <p className="text-sm text-slate-600">
              We&apos;re currently live in Dallas-Fort Worth. Join the waitlist and we&apos;ll let you know when we
              launch near you.
            </p>
            <WaitlistForm
              source="app"
              zip={resolvedZip}
              lat={geoPayload?.lat ?? null}
              lng={geoPayload?.lng ?? null}
              onSubmit={() => track("launch_gate_join_waitlist_click", { src })}
            />
            <button
              type="button"
              className="text-sm font-semibold text-slate-600 underline"
              onClick={() => {
                window.location.assign("https://verami.app");
              }}
            >
              Back to homepage
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
