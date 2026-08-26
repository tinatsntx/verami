import { Navigate, Outlet, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";

import { useAuthSession } from "../hooks/useAuthSession";
import { useSession } from "../hooks/useSession";
import { isLaunchGateFresh, readLaunchGateState, writeLaunchGateState } from "../lib/launchGateStorage";
import { readInviteToken } from "../lib/inviteStorage";
import { checkLaunchStatus } from "../api/launch";
import { launchCopy } from "../content/launchCopy";
import { hasTexasAdmissionSignal } from "../lib/launchRegion";

type RequireLaunchGateProps = {
  children?: ReactNode;
};

export function RequireLaunchGate({ children }: RequireLaunchGateProps) {
  const location = useLocation();
  const { session } = useAuthSession();
  const { session: apiSession } = useSession();

  const callbackUrl = `${location.pathname}${location.search}`;
  const userId = session?.user?.id ?? null;
  const [stored, setStored] = useState(() => readLaunchGateState());
  const [isRechecking, setIsRechecking] = useState(false);
  const attemptedRecheck = useRef<string | null>(null);

  const isFresh = isLaunchGateFresh(stored);
  const inviteToken = readInviteToken();
  const shouldRecheck =
    userId &&
    ((stored == null && !isRechecking) ||
      !isFresh ||
      !stored?.allowed ||
      Boolean(stored?.userId && stored.userId !== userId) ||
      (stored?.userId == null && userId));

  const intakeLocation = useMemo(() => {
    const queryParams = new URLSearchParams(location.search);
    const queryZip = queryParams.get("zip")?.trim() || undefined;
    const queryState = queryParams.get("state")?.trim() || undefined;
    const payload = apiSession?.intake?.payload;
    if (!payload || typeof payload !== "object") {
      return {
        zip: queryZip ?? null,
        city: null,
        state: queryState ?? stored?.verifiedState ?? null,
      };
    }
    const record = payload as Record<string, unknown>;
    const intakeRecordLocation = (record.location as Record<string, unknown> | null) ?? null;
    const zip =
      typeof intakeRecordLocation?.postalCode === "string"
        ? intakeRecordLocation.postalCode
        : typeof record.postalCode === "string"
        ? record.postalCode
        : typeof record.postal_code === "string"
        ? record.postal_code
        : typeof intakeRecordLocation?.postal_code === "string"
        ? intakeRecordLocation.postal_code
        : undefined;
    const city =
      typeof intakeRecordLocation?.city === "string"
        ? intakeRecordLocation.city
        : typeof record.city === "string"
        ? record.city
        : typeof record.cityName === "string"
        ? record.cityName
        : typeof record.city_name === "string"
        ? record.city_name
        : undefined;
    const state =
      typeof intakeRecordLocation?.state === "string"
        ? intakeRecordLocation.state
        : typeof record.state === "string"
        ? record.state
        : undefined;

    const trimmedZip = typeof zip === "string" ? zip.trim() : "";
    const trimmedCity = typeof city === "string" ? city.trim() : "";
    const trimmedState = typeof state === "string" ? state.trim() : "";

    return {
      zip: queryZip || trimmedZip || null,
      city: trimmedCity || null,
      state: queryState || stored?.verifiedState || trimmedState || null,
    };
  }, [apiSession?.intake?.payload, location.search, stored?.verifiedState]);

  const recheckSignature = useMemo(
    () =>
      JSON.stringify({
        userId,
        storedMode: stored?.mode ?? null,
        allowed: stored?.allowed ?? null,
        userIdStored: stored?.userId ?? null,
        intakeLocation,
        inviteTokenPresent: Boolean(inviteToken),
      }),
    [stored?.allowed, stored?.mode, stored?.userId, userId, intakeLocation, inviteToken],
  );

  useEffect(() => {
    if (!shouldRecheck || !userId) {
      return;
    }
    if (attemptedRecheck.current === recheckSignature) {
      return;
    }
    attemptedRecheck.current = recheckSignature;

    let cancelled = false;
    setIsRechecking(true);
    void (async () => {
      try {
        // Authenticated authorization must include the operator-controlled launch
        // mode, pause/cap state, and any invite. A geography-only check is not an
        // admission decision and could otherwise reopen a paused funnel.
        const decision = await checkLaunchStatus({
          ...intakeLocation,
          inviteCode: inviteToken,
        });
        const refreshed = {
          mode: decision.mode,
          allowed: decision.allowed,
          checkedAt: Date.now(),
          userId,
          verifiedState: hasTexasAdmissionSignal(decision.reasonCodes) ? ("TX" as const) : undefined,
          reasonCodes: decision.reasonCodes ?? [],
          riskFlags: decision.riskFlags,
          recommendedAction: decision.allowed ? ("ALLOW" as const) : ("WAITLIST" as const),
          inviteRequired: decision.reason === "INVITE_REQUIRED",
          inviteTokenPresent: Boolean(inviteToken),
        };
        if (!cancelled) {
          setStored(refreshed);
          writeLaunchGateState(refreshed);
        }
      } catch {
        // Keep the existing stored decision and fall through to the existing redirect flow.
        if (!cancelled) {
          setStored((previous) => previous ?? readLaunchGateState());
        }
      } finally {
        if (!cancelled) {
          setIsRechecking(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attemptedRecheck, recheckSignature, shouldRecheck, userId, intakeLocation, inviteToken]);

  const waitingForRecheck =
    Boolean(shouldRecheck) && Boolean(userId) && attemptedRecheck.current !== recheckSignature;

  if (isRechecking || waitingForRecheck) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-100 via-brand-50/30 to-slate-200 px-4">
        <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white px-6 py-5 shadow-md">
          <div className="flex items-center gap-3">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-brand-600" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-slate-800">{launchCopy.launchGate.loading.title}</p>
              <p className="text-xs text-slate-500">{launchCopy.launchGate.loading.body}</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!stored || !isFresh) {
    return (
      <Navigate to={`/launch-gate?callbackUrl=${encodeURIComponent(callbackUrl)}`} replace />
    );
  }

  if (userId && stored.userId && stored.userId !== userId) {
    return (
      <Navigate to={`/launch-gate?callbackUrl=${encodeURIComponent(callbackUrl)}`} replace />
    );
  }
  if (userId && !stored.userId) {
    return (
      <Navigate to={`/launch-gate?callbackUrl=${encodeURIComponent(callbackUrl)}`} replace />
    );
  }

  if (!stored.allowed) {
    return (
      <Navigate to={`/not-live-here-yet?callbackUrl=${encodeURIComponent(callbackUrl)}`} replace />
    );
  }

  if (stored.inviteRequired && !inviteToken && !stored.inviteTokenPresent) {
    return (
      <Navigate to={`/launch-gate?callbackUrl=${encodeURIComponent(callbackUrl)}`} replace />
    );
  }

  if (children) {
    return <>{children}</>;
  }

  return <Outlet />;
}
