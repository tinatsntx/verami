import { Navigate, Outlet, useLocation } from "react-router-dom";
import type { ReactNode } from "react";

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
  const { loading, session } = useSession();
  const location = useLocation();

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

  if (!hasCompletedIntake(session)) {
    const callbackUrl = `${location.pathname}${location.search}`;
    return <Navigate to={`/intake/account?callbackUrl=${encodeURIComponent(callbackUrl)}`} replace />;
  }

  if (children) {
    return <>{children}</>;
  }

  return <Outlet />;
}
