import { Navigate, Outlet, useLocation } from "react-router-dom";
import type { ReactNode } from "react";

import { useAuthSession } from "../hooks/useAuthSession";

type RequireAuthProps = {
  children?: ReactNode;
};

export function RequireAuth({ children }: RequireAuthProps) {
  const { session, loading } = useAuthSession();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
        <div className="rounded-2xl bg-white px-6 py-4 shadow-md">
          <p className="text-sm text-slate-600">Checking your session...</p>
        </div>
      </div>
    );
  }

  if (!session?.user) {
    const callbackUrl = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`} replace />;
  }

  if (children) {
    return <>{children}</>;
  }

  return <Outlet />;
}
