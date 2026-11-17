import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useCallback, useState, type ReactNode } from "react";

import { useSession } from "../hooks/useSession";

type RequireIntakeCompleteProps = {
  children?: ReactNode;
};

function hasCompletedIntake(session: ReturnType<typeof useSession>["session"]): boolean {
  if (!session) {
    return false;
  }
  if (session.user && "intakeComplete" in session.user && session.user.intakeComplete === true) {
    return true;
  }
  return session.intake?.status === "SUBMITTED";
}

export function RequireIntakeComplete({ children }: RequireIntakeCompleteProps) {
  const { loading, session, status, refresh } = useSession();
  const location = useLocation();
  const [retrying, setRetrying] = useState(false);

  const handleRetry = useCallback(async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      await refresh();
    } finally {
      setRetrying(false);
    }
  }, [refresh, retrying]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-100 via-brand-50/30 to-slate-200 px-4">
        <div className="flex w-full max-w-sm items-center gap-3 rounded-2xl border border-slate-200 bg-white px-6 py-5 shadow-md">
          <span
            className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-brand-600"
            aria-hidden="true"
          />
          <div>
            <p className="text-sm font-semibold text-slate-800">Checking intake progress...</p>
            <p className="text-xs text-slate-500">Usually takes just a few seconds.</p>
          </div>
        </div>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-100 via-brand-50/30 to-slate-200 px-4">
        <div className="flex w-full max-w-sm flex-col gap-3 rounded-2xl border border-slate-200 bg-white px-6 py-5 shadow-md">
          <div role="alert">
            <p className="text-sm font-semibold text-slate-800">We could not load your account just now.</p>
            <p className="text-xs text-slate-500">Your progress is safe. Please try again in a moment.</p>
          </div>
          <button
            type="button"
            onClick={() => void handleRetry()}
            disabled={retrying}
            aria-busy={retrying}
            className="self-start rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-500 disabled:opacity-60"
          >
            {retrying ? "Trying again..." : "Try again"}
          </button>
        </div>
      </div>
    );
  }

  if (!hasCompletedIntake(session)) {
    const callbackUrl = `${location.pathname}${location.search}`;
    return <Navigate to={`/intake/account?callbackUrl=${encodeURIComponent(callbackUrl)}`} replace />;
  }

  if (children) {
    return <>{children}</>;
  }

  return <Outlet />;
}
