import { Navigate, Outlet, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";

import { useAuthSession } from "../hooks/useAuthSession";
import { isLaunchGateFresh, readLaunchGateState, writeLaunchGateState } from "../lib/launchGateStorage";
import { readInviteToken } from "../lib/inviteStorage";
import { geoCheck } from "../api/launch";
import { launchCopy } from "../content/launchCopy";

type RequireLaunchGateProps = {
  children?: ReactNode;
};

export function RequireLaunchGate({ children }: RequireLaunchGateProps) {
  const location = useLocation();
  const { session } = useAuthSession();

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

  const recheckSignature = useMemo(
    () =>
      JSON.stringify({
        userId,
        storedMode: stored?.mode ?? null,
        allowed: stored?.allowed ?? null,
        userIdStored: stored?.userId ?? null,
      }),
    [stored?.allowed, stored?.mode, stored?.userId, userId],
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
        const decision = await geoCheck({});
        const refreshed = {
          mode: decision.mode,
          allowed: decision.allowed && decision.mode === "IN_PILOT",
          checkedAt: Date.now(),
          userId,
          reasonCodes: decision.reasonCodes,
          riskFlags: decision.riskFlags,
          vpnLikely: decision.vpnLikely,
          riskScore: decision.riskScore,
          recommendedAction: decision.recommendedAction,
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
  }, [attemptedRecheck, recheckSignature, shouldRecheck, userId]);

  if (isRechecking) {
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
