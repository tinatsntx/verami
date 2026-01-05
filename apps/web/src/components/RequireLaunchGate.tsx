import { Navigate, Outlet, useLocation } from "react-router-dom";
import type { ReactNode } from "react";

import { useAuthSession } from "../hooks/useAuthSession";
import { isLaunchGateFresh, readLaunchGateState } from "../lib/launchGateStorage";
import { readInviteToken } from "../lib/inviteStorage";

type RequireLaunchGateProps = {
  children?: ReactNode;
};

export function RequireLaunchGate({ children }: RequireLaunchGateProps) {
  const location = useLocation();
  const { session } = useAuthSession();

  const callbackUrl = `${location.pathname}${location.search}`;
  const stored = readLaunchGateState();
  const isFresh = isLaunchGateFresh(stored);
  const userId = session?.user?.id ?? null;
  const inviteToken = readInviteToken();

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

  if (stored.mode === "OUT_OF_PILOT") {
    return <Navigate to="/waitlist" replace />;
  }

  if (stored.mode !== "IN_PILOT") {
    return (
      <Navigate to={`/launch-gate?callbackUrl=${encodeURIComponent(callbackUrl)}`} replace />
    );
  }

  if (stored.inviteRequired && !inviteToken) {
    return (
      <Navigate to={`/launch-gate?callbackUrl=${encodeURIComponent(callbackUrl)}`} replace />
    );
  }

  if (children) {
    return <>{children}</>;
  }

  return <Outlet />;
}
