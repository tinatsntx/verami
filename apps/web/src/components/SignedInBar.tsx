import { Link, useNavigate } from "react-router-dom";
import { useMemo } from "react";

import { useAuthSession } from "../hooks/useAuthSession";

export function SignedInBar() {
  const { session, signOut } = useAuthSession();
  const navigate = useNavigate();

  const email = session?.user?.email ?? "Signed in";
  const avatarUrl = session?.user?.image ?? null;
  const initials = useMemo(() => {
    const fallback = email.trim();
    if (!fallback) return "V";
    return fallback[0]?.toUpperCase() ?? "V";
  }, [email]);

  if (!session?.user) {
    return null;
  }

  const handleSignOut = async () => {
    try {
      await signOut("/login");
    } catch (error) {
      console.error("Sign out failed", error);
      navigate("/login", { replace: true });
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 max-w-full items-center gap-3">
          {avatarUrl ? (
            <img src={avatarUrl} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
          ) : (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-900 text-sm font-semibold text-white">
              {initials}
            </div>
          )}
          <div className="flex min-w-0 flex-col text-xs">
            <span className="uppercase tracking-wide text-slate-400">Signed in as</span>
            <span className="break-all text-sm font-semibold text-slate-900">{email}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/dashboard"
            className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-slate-300"
          >
            Back to dashboard
          </Link>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-black"
          >
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
