import { Navigate, Outlet, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";

import { useAuthSession } from "../hooks/useAuthSession";

type RequireAuthProps = {
  children?: ReactNode;
};

export function RequireAuth({ children }: RequireAuthProps) {
  const { session, loading, refreshSession } = useAuthSession();
  const location = useLocation();
  const [loadingStalled, setLoadingStalled] = useState(false);
  const callbackUrl = `${location.pathname}${location.search}`;

  useEffect(() => {
    if (!loading) {
      setLoadingStalled(false);
      return;
    }
    const timeoutId = window.setTimeout(() => {
      setLoadingStalled(true);
    }, 12000);
    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [loading]);

  if (loading) {
    if (loadingStalled) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
          <div className="w-full max-w-md space-y-3 rounded-2xl border border-slate-200 bg-white px-6 py-5 shadow-md">
            <h2 className="text-base font-semibold text-slate-900">Still checking your session</h2>
            <p className="text-sm text-slate-600">
              This is taking longer than expected. You can retry, or go to login.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void refreshSession()}
                className="inline-flex items-center justify-center rounded-md bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-500"
              >
                Retry
              </button>
              <a
                href={`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`}
                className="inline-flex items-center justify-center rounded-md border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-100"
              >
                Go to login
              </a>
            </div>
          </div>
        </div>
      );
    }
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
        <div className="rounded-2xl bg-white px-6 py-4 shadow-md">
          <p className="text-sm text-slate-600">Checking your session...</p>
        </div>
      </div>
    );
  }

  if (!session?.user) {
    return <Navigate to={`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`} replace />;
  }

  if (children) {
    return <>{children}</>;
  }

  return <Outlet />;
}
