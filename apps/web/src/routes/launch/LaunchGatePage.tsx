import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { checkLaunchStatus, type LaunchGeoInput, type LaunchStatusDecision } from "../../api/launch";
import { fetchIntakeStatus } from "../../api/intakeStatus";
import { MemberJourneyCard } from "../../components/member/MemberJourneyCard";
import { ConnectionArtwork } from "../../components/ConnectionArtwork";
import { launchCopy } from "../../content/launchCopy";
import { useAuthSession } from "../../hooks/useAuthSession";
import { useSession } from "../../hooks/useSession";
import { readInviteToken, writeInviteToken } from "../../lib/inviteStorage";
import {
  hasConfirmedOutsideTexasSignal,
  hasTexasAdmissionSignal,
  isTexasLocation,
  isTexasState,
  isTexasZip,
} from "../../lib/launchRegion";
import { writeLaunchGateState } from "../../lib/launchGateStorage";
import { buildStaticMemberJourney } from "../../lib/memberJourney";

type GateView = "loading" | "eligible" | "needs_geo" | "ineligible" | "error";
type RunCheckOptions = { requestPreciseLocation?: boolean; zip?: string | null };
type GeoPermissionState = "granted" | "prompt" | "denied" | "unavailable";

const GEOLOCATION_TIMEOUT_MS = 12000;
const GEOLOCATION_MAX_AGE_MS = 30000;
const CITY_STATE_SEPARATOR = /,/;
const GEO_REASON_COPY: Partial<Record<string, string>> = {
  NO_GEO_PERMISSION: "Location permission is currently blocked or unavailable in your browser.",
  LOW_ACCURACY_GPS: "We received location data but accuracy was too low to confirm pilot eligibility.",
  IP_OUT_OF_PILOT_COARSE: "Network location looks outside Texas, but this can be wrong without precise GPS.",
  COARSE_SIGNAL_NEEDS_GEO_CONFIRMATION: "We still need a precise location check to confirm Texas access.",
  IP_OUTSIDE_US_COARSE: "Your network appears outside the U.S., which can happen with relay/VPN routing.",
};

const getStringValue = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
};

const splitCityAndState = (value: string): { city: string | null; state: string | null } => {
  const city = getStringValue(value?.split(CITY_STATE_SEPARATOR)[0]);
  const state = getStringValue(value?.split(CITY_STATE_SEPARATOR).slice(1).join(",")?.trim());
  return { city, state };
};

const pickIntakeLocation = (
  payload: unknown,
): { zip: string | null; city: string | null; state: string | null } => {
  if (!payload || typeof payload !== "object") {
    return { zip: null, city: null, state: null };
  }
  const record = payload as Record<string, unknown>;
  const location = (record.location as Record<string, unknown> | null) ?? null;
  const zip =
    getStringValue((location as Record<string, unknown> | null)?.postalCode) ??
    getStringValue((record as Record<string, unknown>).postalCode) ??
    getStringValue((record as Record<string, unknown>).postal_code) ??
    getStringValue((location as Record<string, unknown> | null)?.postal_code);
  const rawCity = getStringValue((location as Record<string, unknown> | null)?.city);
  const citySplit = rawCity ? splitCityAndState(rawCity) : { city: null, state: null };
  const rawTopLevelCity =
    getStringValue((record as Record<string, unknown>).city) ??
    getStringValue((record as Record<string, unknown>).cityName) ??
    getStringValue((record as Record<string, unknown>).city_name);
  const topCitySplit = rawTopLevelCity ? splitCityAndState(rawTopLevelCity) : { city: null, state: null };
  const state =
    getStringValue((location as Record<string, unknown> | null)?.state) ??
    getStringValue((record as Record<string, unknown>).state) ??
    topCitySplit.state ??
    citySplit.state;
  return {
    zip: zip,
    city: rawCity ?? topCitySplit.city ?? citySplit.city,
    state,
  };
};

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
  const { session: apiSession } = useSession();
  const sessionUserId = session?.user?.id ?? null;
  const sessionUserEmail = session?.user?.email ?? null;
  const intakeLocation = useMemo(() => pickIntakeLocation(apiSession?.intake?.payload), [apiSession?.intake?.payload]);
  const [view, setView] = useState<GateView>("loading");
  const [geoPermission, setGeoPermission] = useState<GeoPermissionState>("unavailable");
  const [zipInput, setZipInput] = useState("");
  const [zipError, setZipError] = useState<string | null>(null);
  const [isZipChecking, setIsZipChecking] = useState(false);
  const [isContinuing, setIsContinuing] = useState(false);
  const [lastDecision, setLastDecision] = useState<LaunchStatusDecision | null>(null);

  const callbackUrl = useMemo(() => {
    const params = new URLSearchParams(location.search);
    const fromQuery = params.get("callbackUrl");
    if (fromQuery && fromQuery.startsWith("/")) {
      return fromQuery;
    }
    return "/intake/account";
  }, [location.search]);
  const existingAccountCallbackUrl = useMemo(() => {
    const params = new URLSearchParams(location.search);
    const fromQuery = params.get("callbackUrl");
    if (fromQuery && fromQuery.startsWith("/")) {
      return fromQuery;
    }
    return "/dashboard";
  }, [location.search]);
  const inviteCodeFromQuery = useMemo(() => {
    const params = new URLSearchParams(location.search);
    const invite = params.get("invite");
    if (!invite) return null;
    const trimmed = invite.trim();
    return trimmed.length ? trimmed : null;
  }, [location.search]);
  const zipFromQuery = useMemo(() => {
    const params = new URLSearchParams(location.search);
    const callback = params.get("callbackUrl");
    const callbackQueryIndex = callback?.indexOf("?") ?? -1;
    const callbackParams =
      callback && callbackQueryIndex >= 0 ? new URLSearchParams(callback.slice(callbackQueryIndex + 1)) : null;
    const zip = [params.get("zip"), callbackParams?.get("zip")]
      .map((value) => value?.trim() ?? "")
      .find((value) => /^\d{5}$/.test(value));
    return zip ?? null;
  }, [location.search]);
  const stateFromQuery = useMemo(() => {
    const params = new URLSearchParams(location.search);
    const callback = params.get("callbackUrl");
    const callbackQueryIndex = callback?.indexOf("?") ?? -1;
    const callbackParams =
      callback && callbackQueryIndex >= 0 ? new URLSearchParams(callback.slice(callbackQueryIndex + 1)) : null;
    const state = [params.get("state"), callbackParams?.get("state")]
      .map((value) => value?.trim() ?? "")
      .find((value) => isTexasState(value));
    return state ? "TX" : null;
  }, [location.search]);
  const callbackUrlWithLocation = useMemo(() => {
    let next = callbackUrl;
    if (zipFromQuery && !/(?:[?&])zip=/.test(next)) {
      const separator = next.includes("?") ? "&" : "?";
      next = `${next}${separator}zip=${encodeURIComponent(zipFromQuery)}`;
    }
    if (stateFromQuery && !/(?:[?&])state=/.test(next)) {
      const separator = next.includes("?") ? "&" : "?";
      next = `${next}${separator}state=${encodeURIComponent(stateFromQuery)}`;
    }
    return next;
  }, [callbackUrl, stateFromQuery, zipFromQuery]);
  const existingAccountCallbackUrlWithLocation = useMemo(() => {
    let next = existingAccountCallbackUrl;
    if (zipFromQuery && !/(?:[?&])zip=/.test(next)) {
      const separator = next.includes("?") ? "&" : "?";
      next = `${next}${separator}zip=${encodeURIComponent(zipFromQuery)}`;
    }
    if (stateFromQuery && !/(?:[?&])state=/.test(next)) {
      const separator = next.includes("?") ? "&" : "?";
      next = `${next}${separator}state=${encodeURIComponent(stateFromQuery)}`;
    }
    return next;
  }, [existingAccountCallbackUrl, stateFromQuery, zipFromQuery]);
  const waitlistPath = useMemo(() => {
    const params = new URLSearchParams();
    if (zipFromQuery) {
      params.set("zip", zipFromQuery);
    }
    if (stateFromQuery) {
      params.set("state", stateFromQuery);
    }
    const query = params.toString();
    return query ? `/waitlist?${query}` : "/waitlist";
  }, [stateFromQuery, zipFromQuery]);

  // A confirmed waitlist recommendation requires the server to make a hard
  // outside-Texas decision. Positive coarse Texas evidence (including the
  // privacy-safe state handoff) suppresses it even if a stale or transient
  // response says the user cannot continue yet.
  const hasCoarseTexasEvidence =
    isTexasState(stateFromQuery) ||
    isTexasZip(zipFromQuery) ||
    isTexasLocation(intakeLocation);
  const hasServerTexasEvidence = hasTexasAdmissionSignal(lastDecision?.reasonCodes);
  const canOfferWaitlist =
    hasConfirmedOutsideTexasSignal(lastDecision?.mode, lastDecision?.reasonCodes) &&
    !hasCoarseTexasEvidence &&
    !hasServerTexasEvidence;

  useEffect(() => {
    if (!inviteCodeFromQuery) return;
    writeInviteToken(inviteCodeFromQuery);
  }, [inviteCodeFromQuery]);

  useEffect(() => {
    if (zipFromQuery) {
      setZipInput(zipFromQuery);
    }
  }, [zipFromQuery]);

  useEffect(() => {
    const permissionsApi = (typeof navigator !== "undefined" ? navigator.permissions : undefined) as
      | { query?: (input: { name: PermissionName }) => Promise<{ state: PermissionState }> }
      | undefined;
    if (!permissionsApi?.query) {
      setGeoPermission("unavailable");
      return;
    }

    void permissionsApi
      .query({ name: "geolocation" as PermissionName })
      .then((result) => {
        if (result.state === "granted" || result.state === "prompt" || result.state === "denied") {
          setGeoPermission(result.state);
          return;
        }
        setGeoPermission("unavailable");
      })
      .catch(() => {
        setGeoPermission("unavailable");
      });
  }, []);

  const runCheck = useCallback(async (options: RunCheckOptions = {}) => {
    setView("loading");
    setLastDecision(null);
    try {
      const normalizedZip = options.zip?.trim() ?? "";
      const shouldRequestPreciseLocation = options.requestPreciseLocation !== false;
      let geoInput: LaunchGeoInput = normalizedZip
        ? { zip: normalizedZip, ...(stateFromQuery ? { state: stateFromQuery } : {}) }
        : { ...intakeLocation, ...(stateFromQuery ? { state: stateFromQuery } : {}) };

      if (shouldRequestPreciseLocation) {
        const preciseLocation = await requestPreciseLocation();
        if (preciseLocation?.lat != null && preciseLocation.lng != null) {
          geoInput = { ...geoInput, ...preciseLocation };
        }
      }
      if (!normalizedZip) {
        if (!geoInput.zip) {
          geoInput.zip = intakeLocation.zip;
        }
        if (!geoInput.city) {
          geoInput.city = intakeLocation.city;
        }
        if (!geoInput.state) {
          geoInput.state = intakeLocation.state;
        }
      }

      const inviteCode = inviteCodeFromQuery ?? readInviteToken();
      const decision = await checkLaunchStatus({
        ...geoInput,
        inviteCode,
      });
      setLastDecision(decision);
      writeLaunchGateState({
        mode: decision.mode,
        allowed: decision.allowed,
        checkedAt: Date.now(),
        userId: sessionUserId,
        verifiedState: hasTexasAdmissionSignal(decision.reasonCodes) ? "TX" : undefined,
        reasonCodes: decision.reasonCodes ?? [],
        riskFlags: decision.riskFlags,
        inviteTokenPresent: Boolean(inviteCode),
        inviteRequired: decision.reason === "INVITE_REQUIRED",
      });
      if (decision.allowed) {
        setZipError(null);
        setView("eligible");
        return;
      }
      if (decision.reason === "GEO_REQUIRED" || decision.recommendedNextStep === "REQUEST_GEO") {
        setView("needs_geo");
      } else {
        setView("ineligible");
      }
    } catch {
      setView("error");
    }
  }, [intakeLocation, inviteCodeFromQuery, sessionUserId, stateFromQuery]);

  const resolveContinueTarget = useCallback(async (target: string) => {
    if (!sessionUserId) {
      return target;
    }
    if (!target.startsWith("/intake")) {
      return target;
    }
    try {
      const intakeStatus = await fetchIntakeStatus({
        userId: sessionUserId,
        email: sessionUserEmail,
      });
      if (intakeStatus.isComplete) {
        return "/dashboard";
      }
      if (intakeStatus.nextStepPath.startsWith("/intake")) {
        let next = intakeStatus.nextStepPath;
        if (zipFromQuery && !/(?:[?&])zip=/.test(next)) {
          const separator = next.includes("?") ? "&" : "?";
          next = `${next}${separator}zip=${encodeURIComponent(zipFromQuery)}`;
        }
        if (stateFromQuery && !/(?:[?&])state=/.test(next)) {
          const separator = next.includes("?") ? "&" : "?";
          next = `${next}${separator}state=${encodeURIComponent(stateFromQuery)}`;
        }
        return next;
      }
    } catch {
      // Fall through to the passed target.
    }
    return target;
  }, [sessionUserEmail, sessionUserId, stateFromQuery, zipFromQuery]);

  useEffect(() => {
    void runCheck({ requestPreciseLocation: true, zip: zipFromQuery });
  }, [runCheck, zipFromQuery]);

  const handleContinue = useCallback(async () => {
    if (isContinuing) return;
    setIsContinuing(true);
    try {
      if (sessionUserId) {
        const destination = await resolveContinueTarget(callbackUrlWithLocation);
        navigate(destination, { replace: true });
        return;
      }
      navigate(`/login?callbackUrl=${encodeURIComponent(callbackUrlWithLocation)}`, { replace: true });
    } finally {
      setIsContinuing(false);
    }
  }, [callbackUrlWithLocation, isContinuing, navigate, resolveContinueTarget, sessionUserId]);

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

  const showZipFallback = useMemo(() => view === "needs_geo", [view]);
  const geoReasonHints = useMemo(
    () =>
      Array.from(new Set((lastDecision?.reasonCodes ?? []).map((code) => GEO_REASON_COPY[code]).filter(Boolean))) as string[],
    [lastDecision?.reasonCodes],
  );
  const launchJourney = useMemo(() => {
    const attentionStepIds: Array<"join"> = [];
    if (view === "needs_geo" || view === "ineligible" || view === "error") {
      attentionStepIds.push("join");
    }

    return buildStaticMemberJourney({
      title: "How the member journey hands off",
      summary: sessionUserId
        ? canOfferWaitlist
          ? "This location is outside Texas. Join the waitlist for a future regional opening."
          : "You are still at the access checkpoint. Once Texas access is confirmed, Verami sends you back to the right member step automatically."
        : canOfferWaitlist
          ? "This location is outside Texas. Join the waitlist for a future regional opening."
          : "Access comes first. Once Texas access is confirmed, account creation hands off into verification, profile setup, curated matches, planning, and safety support.",
      currentStepId: "join",
      completedStepIds: sessionUserId ? ["join"] : [],
      attentionStepIds,
      nextAction:
        view === "eligible"
          ? {
              label: sessionUserId ? "Continue into your account" : "Create account and start intake",
              detail: sessionUserId
                ? "We will route you to the right next step instead of dropping you back at the beginning."
                : "Once access is confirmed, the next handoff is account creation and trust setup.",
              href: null,
            }
          : canOfferWaitlist
            ? {
                label: "Join the waitlist",
                detail: "This location is outside Texas, so the waitlist is the next available path.",
                href: waitlistPath,
              }
            : null,
      customSummaries: {
        join:
          view === "eligible"
            ? "Texas access is available, so you can keep moving without guessing where to go next."
            : canOfferWaitlist
              ? "This location is outside Texas and can use the waitlist for a future opening."
              : "We are still confirming location access. Retry precise location or use the ZIP check before taking the next step.",
        verify: "After access, trust checks unlock chat and reduce avoidable friction later.",
        profile: "Once access is live, your next focus is building enough profile signal for curated intros.",
      },
    });
  }, [canOfferWaitlist, sessionUserId, view, waitlistPath]);

  return (
    <main className="verami-canvas verami-form min-h-screen px-4 py-5 sm:px-8 sm:py-12">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_20px_70px_rgba(30,27,75,0.06)] sm:p-10">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2"><img src="/media/verami/verami_logo_mark.svg" alt="" className="h-8 w-8" /><span className="text-lg font-semibold tracking-tight text-brand-900">verami</span></div>
          <button
            type="button"
            className="text-sm font-semibold text-brand-700 underline underline-offset-2"
            onClick={() => navigate(`/login?callbackUrl=${encodeURIComponent(existingAccountCallbackUrlWithLocation)}`)}
          >
            Log in to existing account
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-2xl bg-brand-50/70 px-5 py-2">
          <p className="max-w-40 text-sm font-medium leading-relaxed text-brand-900">A little intention.<br />A real connection.</p>
          <ConnectionArtwork className="h-28 w-32 shrink-0 text-brand-600" />
        </div>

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
              disabled={isContinuing}
              aria-busy={isContinuing}
            >
              {isContinuing ? "Opening your account…" : sessionUserId ? launchCopy.launchGate.eligible.primaryCta : "Create account & start intake"}
            </button>
            {!sessionUserId && (
              <button
                type="button"
                className="w-fit text-sm font-semibold text-slate-600 underline"
                onClick={() => navigate(`/login?callbackUrl=${encodeURIComponent(existingAccountCallbackUrlWithLocation)}`)}
              >
                Already have an account? Log in instead
              </button>
            )}
            {canOfferWaitlist && (
              <button
                type="button"
                className="w-fit text-sm font-semibold text-slate-600 underline"
                onClick={() => navigate(waitlistPath)}
              >
                {launchCopy.launchGate.eligible.secondaryLink}
              </button>
            )}
          </>
        )}

        {view === "needs_geo" && (
          <>
            <h1 className="text-3xl font-semibold text-slate-900">We need your precise location to confirm Texas access.</h1>
            <p className="text-sm text-slate-600 sm:text-base">
              We could not verify pilot eligibility from network data alone. This does not mean you are out of area.
            </p>
            {geoPermission === "denied" ? (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                Location permission is blocked. Allow location for <strong>intake.verami.app</strong> in your browser settings,
                then tap retry.
              </p>
            ) : null}
            {geoReasonHints.length ? (
              <ul className="list-disc space-y-1 pl-5 text-xs text-slate-600">
                {geoReasonHints.map((hint) => (
                  <li key={hint}>{hint}</li>
                ))}
              </ul>
            ) : null}
            <button
              type="button"
              className="w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-brand-700"
              onClick={() => void runCheck({ requestPreciseLocation: true })}
            >
              Enable location and retry
            </button>
            {showZipFallback && (
              <form className="grid gap-2 rounded-xl border border-slate-200 p-4" onSubmit={handleZipCheck}>
                <label className="text-sm font-medium text-slate-700" htmlFor="launch-gate-zip">
                  Re-check with ZIP (fallback)
                </label>
                <p className="text-xs text-slate-500">
                  ZIP helps only as a coarse fallback. It does not override safety checks.
                </p>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    id="launch-gate-zip"
                    inputMode="numeric"
                    autoComplete="postal-code"
                    maxLength={5}
                    value={zipInput}
                    onChange={(event) => setZipInput(event.target.value.replace(/\D/g, "").slice(0, 5))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none ring-brand-300 focus:ring"
                    placeholder="78701"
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
            <p className="text-xs text-slate-500">If you already have an account, use the login link above.</p>
          </>
        )}

        {view === "ineligible" && (
          <>
            <h1 className="text-3xl font-semibold text-slate-900">
              {canOfferWaitlist ? launchCopy.launchGate.ineligible.title : launchCopy.launchGate.ineligible.uncertainTitle}
            </h1>
            <p className="text-sm text-slate-600 sm:text-base">
              {canOfferWaitlist ? launchCopy.launchGate.ineligible.body : launchCopy.launchGate.ineligible.uncertainBody}
            </p>
            <p className="text-xs text-slate-500">
              If this looks wrong, retry with precise location enabled on your browser/device.
            </p>
            {canOfferWaitlist ? (
              <button
                type="button"
                className="w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-brand-700"
                onClick={() => navigate(waitlistPath)}
              >
                {launchCopy.launchGate.ineligible.primaryCta}
              </button>
            ) : null}
            <button
              type="button"
              className="w-full rounded-xl border border-brand-600 px-4 py-3 text-sm font-semibold text-brand-700 transition hover:bg-brand-50"
              onClick={() => void runCheck({ requestPreciseLocation: true })}
            >
              {launchCopy.launchGate.ineligible.secondaryCta}
            </button>
            {canOfferWaitlist ? (
              <p className="text-xs text-slate-500">{launchCopy.launchGate.ineligible.reassurance}</p>
            ) : null}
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
            <p className="text-xs text-slate-500">If you already have an account, use the login link above.</p>
          </>
        )}
        {(view === "needs_geo" || view === "ineligible" || view === "error") && (
          <Link
            to={waitlistPath}
            className="inline-flex min-h-11 w-fit items-center rounded text-sm font-semibold text-brand-700 underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-600"
          >
            Outside Texas? Join the nationwide waitlist.
          </Link>
        )}
        <details className="mt-2 border-t border-slate-200 pt-4">
          <summary className="cursor-pointer py-2 text-sm font-medium text-slate-600">How Verami works</summary>
          <div className="mt-3"><MemberJourneyCard model={launchJourney} compact /></div>
        </details>
      </div>
    </main>
  );
}
