import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import {
  checkLaunchStatus,
  fetchLaunchStatus,
  type LaunchStatusDecision,
  type LaunchStatus,
} from "../../api/launch";
import { HttpError } from "../../api/http";
import {
  isRetryableError,
  logRequestId,
  normalizeFieldErrors,
  readErrorEnvelope,
  resolveRequestId,
} from "../../api/errorEnvelope";
import { writeLaunchGateState } from "../../lib/launchGateStorage";
import { useAuthSession } from "../../hooks/useAuthSession";
import { readInviteToken, writeInviteToken } from "../../lib/inviteStorage";
import { WaitlistForm } from "./WaitlistForm";
import { buildLaunchGateNextPath, getGateHintMessage, getLaunchGateVariant } from "./launchGateUtils";

type GeoPayload = {
  lat?: number | null;
  lng?: number | null;
  accuracyMeters?: number | null;
  zip?: string | null;
};

type GateState =
  | "idle"
  | "requesting_geo"
  | "checking"
  | "in_pilot"
  | "out_of_pilot"
  | "need_zip"
  | "step_up"
  | "invite_required"
  | "error";

type InviteState = "idle" | "checking" | "valid" | "invalid";

const DEBUG = false;

export function LaunchGatePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const params = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const src = params.get("src");
  const gateHint = params.get("gate");
  const callbackUrl = params.get("callbackUrl");
  const inviteParam = params.get("invite");

  const { session } = useAuthSession();
  const [zip, setZip] = useState("");
  const [gateState, setGateState] = useState<GateState>("idle");
  const [geoPayload, setGeoPayload] = useState<GeoPayload | null>(null);
  const [lastDecision, setLastDecision] = useState<LaunchStatusDecision | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zipError, setZipError] = useState<string | null>(null);
  const [retryableError, setRetryableError] = useState(false);
  const [lastGeoAttempt, setLastGeoAttempt] = useState<GeoPayload | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [showZip, setShowZip] = useState(false);
  const [launchStatus, setLaunchStatus] = useState<LaunchStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [inviteToken, setInviteToken] = useState(() => inviteParam ?? readInviteToken() ?? "");
  const [inviteState, setInviteState] = useState<InviteState>("idle");
  const [inviteError, setInviteError] = useState<string | null>(null);
  const variant = useMemo(() => getLaunchGateVariant(src), [src]);
  const gateHintMessage = useMemo(() => getGateHintMessage(gateHint), [gateHint]);
  const nextPath = useMemo(
    () => buildLaunchGateNextPath({ src, callbackUrl }),
    [src, callbackUrl],
  );
  const regionName = launchStatus?.name ?? "Dallas-Fort Worth";
  const inviteRequired = launchStatus?.inviteRequired ?? false;
  const isWaitlistOnly = launchStatus?.mode === "WAITLIST_ONLY";
  const inviteValid = inviteState === "valid";
  const needsInvite = inviteRequired && !inviteValid;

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

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const status = await fetchLaunchStatus();
        if (!active) return;
        setLaunchStatus(status);
        setStatusError(null);
      } catch (err) {
        if (!active) return;
        console.error("launch gate status failed", err);
        if (err instanceof HttpError) {
          const status = err.response.status;
          if (status === 401 || status === 404) {
            setStatusError(null);
            return;
          }
        }
        setStatusError("We could not load launch status. Please try again.");
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const proceedToNextStep = useCallback(() => {
    track("launch_gate_continue_to_intake", { src });
    navigate(nextPath, { replace: true });
  }, [navigate, nextPath, src, track]);

  const handleInviteValidation = useCallback(
    async (token: string) => {
      const trimmed = token.trim();
      if (!trimmed) {
        setInviteError("Enter an invite code to continue.");
        setInviteState("invalid");
        return;
      }
      if (isWaitlistOnly) {
        setInviteError("We're in waitlist-only mode right now.");
        setInviteState("invalid");
        return;
      }
      setInviteState("checking");
      setInviteError(null);
      try {
        const result = await validateInviteToken(trimmed);
        if (!result.valid) {
          setInviteState("invalid");
          setInviteError("Invite code not recognized. Please double-check.");
          return;
        }
        setInviteState("valid");
        setInviteError(null);
        writeInviteToken(trimmed);
        track("launch_gate_invite_valid", { src });
        if (lastDecision?.allowed && lastDecision.mode === "IN_PILOT") {
          proceedToNextStep();
        }
      } catch (err) {
        console.error("invite validation failed", err);
        setInviteState("invalid");
        setInviteError("We could not validate that invite right now. Try again.");
      }
    },
    [isWaitlistOnly, lastDecision, proceedToNextStep, src, track],
  );

  useEffect(() => {
    if (inviteParam) {
      setInviteToken(inviteParam);
      setInviteState("idle");
      setInviteError(null);
    }
  }, [inviteParam]);

  useEffect(() => {
    if (!inviteRequired) return;
    if (!inviteToken) return;
    if (inviteState !== "idle") return;
    void handleInviteValidation(inviteToken);
  }, [handleInviteValidation, inviteRequired, inviteState, inviteToken]);

  const handleDecision = useCallback(
    (response: LaunchStatusDecision, payload: GeoPayload) => {
      setGeoPayload(payload);
      setLastDecision(response);
      const inviteTokenPresent = inviteValid || Boolean(readInviteToken());
      writeLaunchGateState({
        mode: response.mode,
        allowed: response.allowed,
        checkedAt: Date.now(),
        userId: session?.user?.id ?? null,
        reasonCodes: response.reasonCodes,
        riskFlags: response.riskFlags,
        vpnLikely: response.vpnLikely,
        riskScore: response.riskScore,
        recommendedAction: response.recommendedAction,
        inviteRequired,
        inviteTokenPresent,
      });
      track("launch_gate_geo_result", {
        mode: response.mode,
        reasonCodes: response.reasonCodes,
        riskFlags: response.riskFlags,
        vpnLikely: response.vpnLikely,
        riskScore: response.riskScore,
        recommendedAction: response.recommendedAction,
        src,
      });

      if (isWaitlistOnly) {
        setGateState("out_of_pilot");
        setInfo("We're currently in waitlist-only mode. Join the list to stay updated.");
        return;
      }

      if (response.allowed && response.mode === "IN_PILOT") {
        if (needsInvite) {
          setGateState("invite_required");
          setInfo("This pilot is invite-only. Enter your invite code to continue.");
          return;
        }
        setGateState("in_pilot");
        proceedToNextStep();
        return;
      }

      if (response.reason === "INVITE_REQUIRED") {
        setGateState("invite_required");
        setInfo("This pilot is invite-only. Enter your invite code to continue.");
        return;
      }

      if (response.needsWaitlist) {
        setGateState("out_of_pilot");
        return;
      }

      setGateState("need_zip");
      setShowZip(true);
      setInfo("No worries - enter your ZIP to check availability.");
    },
    [inviteRequired, isWaitlistOnly, proceedToNextStep, session?.user?.id, src, track],
  );

  const handleInviteValidation = useCallback(
    async (token: string) => {
      const trimmed = token.trim();
      if (!trimmed) {
        setInviteError("Enter an invite code to continue.");
        setInviteState("invalid");
        return;
      }
      if (isWaitlistOnly) {
        setInviteError("We're in waitlist-only mode right now.");
        setInviteState("invalid");
        return;
      }
      setInviteState("checking");
      setInviteError(null);
      try {
        const result = await checkLaunchStatus({ inviteCode: trimmed });
        if (!result.inviteAccepted) {
          setInviteState("invalid");
          setInviteError("Invite code not recognized. Please double-check.");
          return;
        }
        setInviteState("valid");
        setInviteError(null);
        writeInviteToken(trimmed);
        track("launch_gate_invite_valid", { src });
        if (lastGeoAttempt) {
          const updated = await checkLaunchStatus({ ...lastGeoAttempt, inviteCode: trimmed });
          handleDecision(updated, lastGeoAttempt);
          return;
        }
        if (lastDecision?.allowed) {
          proceedToNextStep();
        }
      } catch (err) {
        console.error("invite validation failed", err);
        setInviteState("invalid");
        setInviteError("We could not validate that invite right now. Try again.");
      }
    },
    [handleDecision, isWaitlistOnly, lastDecision, lastGeoAttempt, proceedToNextStep, src, track],
  );

  useEffect(() => {
    if (inviteParam) {
      setInviteToken(inviteParam);
      setInviteState("idle");
      setInviteError(null);
    }
  }, [inviteParam]);

  useEffect(() => {
    if (isWaitlistOnly) return;
    if (!inviteToken) return;
    if (inviteState !== "idle") return;
    void handleInviteValidation(inviteToken);
  }, [handleInviteValidation, inviteState, inviteToken, isWaitlistOnly]);

  const runGeoCheck = useCallback(
    async (payload: GeoPayload) => {
      setGateState("checking");
      setError(null);
      setZipError(null);
      setRetryableError(false);
      setLastGeoAttempt(payload);
      setInfo(null);
      try {
        const normalizedInvite = inviteState === "valid" ? inviteToken.trim() : "";
        const response = await checkLaunchStatus({
          ...payload,
          inviteCode: normalizedInvite ? normalizedInvite : null,
        });
        handleDecision(response, payload);
      } catch (err) {
        console.error("launch gate check failed", err);
        const envelope = await readErrorEnvelope(err);
        const fields = normalizeFieldErrors(envelope?.details?.fields as Record<string, unknown> | undefined);
        const requestId = resolveRequestId(err, envelope);
        logRequestId("launch-gate", requestId);
        setRetryableError(isRetryableError(envelope, err));
        if (fields.zip) {
          setZipError(fields.zip);
        }
        setError(envelope?.message ?? "We could not confirm your location. Please try again.");
        setGateState("error");
      }
    },
    [handleDecision, inviteState, inviteToken],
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
      setZipError("Enter a valid 5-digit ZIP code.");
      setError(null);
      return;
    }
    setShowZip(true);
    await runGeoCheck({ zip: trimmed });
  }, [runGeoCheck, zip]);

  const isLandingVariant = variant === "landing";
  const isBusy = gateState === "checking" || gateState === "requesting_geo";
  const showWaitlist = gateState === "out_of_pilot";
  const showZipSection = showZip || gateState === "need_zip";
  const inviteBusy = inviteState === "checking";
  const showInviteSection = inviteRequired || gateState === "invite_required";

  const resolvedZip = useMemo(() => {
    if (geoPayload?.zip) {
      return geoPayload.zip;
    }
    const trimmed = zip.trim();
    return trimmed ? trimmed : null;
  }, [geoPayload?.zip, zip]);

  const title = isLandingVariant ? `Welcome - we're live in ${regionName}` : "Confirm your area";
  const bodyCopy = isLandingVariant
    ? "We're starting local to keep match quality high. To confirm you're in our pilot area, we'll need your location (or a ZIP)."
    : `We're currently live in ${regionName}. Confirm your location to get started, or enter your ZIP to check availability.`;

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
          {statusError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-600">
              {statusError}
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
              We will only use your location to confirm you are inside the {regionName} pilot region.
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
                  className={`w-full rounded-xl border px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${zipError ? "border-rose-400" : "border-slate-200"}`}
                  value={zip}
                  onChange={(event) => {
                    setZip(event.target.value);
                    setZipError(null);
                  }}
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
              {zipError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-600">
                  {zipError}
                </div>
              )}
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
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>{error}</span>
              {retryableError && lastGeoAttempt ? (
                <button
                  type="button"
                  onClick={() => void runGeoCheck(lastGeoAttempt)}
                  disabled={isBusy}
                  className="rounded-lg border border-rose-200 bg-white px-3 py-1 text-xs font-semibold text-rose-600 transition hover:bg-rose-100"
                >
                  Try again
                </button>
              ) : null}
            </div>
          </div>
        )}

        {showInviteSection && (
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-6">
            <h2 className="text-lg font-semibold text-slate-900">Invite access</h2>
            <p className="text-sm text-slate-600">
              {inviteRequired
                ? "This pilot is invite-only. Enter your invite code to continue."
                : "Have an invite code? Enter it to unlock early access."}
            </p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                type="text"
                placeholder="Invite code"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
                value={inviteToken}
                onChange={(event) => {
                  setInviteToken(event.target.value);
                  setInviteError(null);
                  setInviteState("idle");
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void handleInviteValidation(inviteToken);
                  }
                }}
              />
              <button
                type="button"
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-900 transition hover:border-brand-300 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-70"
                onClick={() => void handleInviteValidation(inviteToken)}
                disabled={inviteBusy}
              >
                {inviteBusy ? "Validating..." : "Validate"}
              </button>
            </div>
            {inviteState === "valid" && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
                Invite verified. You can continue once your location is confirmed.
              </div>
            )}
            {inviteError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-600">
                {inviteError}
              </div>
            )}
          </div>
        )}

        {showStepUp && (
          <div className="space-y-4 rounded-2xl border border-amber-200 bg-amber-50 p-6">
            <h2 className="text-lg font-semibold text-slate-900">Quick verification required</h2>
            <p className="text-sm text-slate-700">{stepUpMessage}</p>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-black"
                onClick={() => navigate("/intake/media")}
              >
                Start verification
              </button>
              <button
                type="button"
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-900 transition hover:border-slate-300 hover:bg-slate-50"
                onClick={proceedToNextStep}
              >
                Continue to intake
              </button>
            </div>
            <p className="text-xs text-slate-600">
              You can also disable your VPN and re-check your location at any time.
            </p>
          </div>
        )}

        {showWaitlist && (
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-6">
            <h2 className="text-lg font-semibold text-slate-900">Not live in your area yet</h2>
            <p className="text-sm text-slate-600">
              We&apos;re currently live in {regionName}. Join the waitlist and we&apos;ll let you know when we launch
              near you.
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
