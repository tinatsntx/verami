import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { getSession, signOut, type AuthSession } from "../../lib/authClient";

type Status = "loading" | "authenticated" | "unauthenticated";

export function DashboardPage() {
  const navigate = useNavigate();
  const [status, setStatus] = useState<Status>("loading");
  const [session, setSession] = useState<AuthSession | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const loadSession = async () => {
      try {
        const data = await getSession();
        if (!active) {
          return;
        }
        if (data?.user) {
          setSession(data);
          setStatus("authenticated");
          return;
        }
        setStatus("unauthenticated");
        navigate("/login", { replace: true });
      } catch (err) {
        console.error("Failed to load session", err);
        if (active) {
          setStatus("unauthenticated");
          navigate("/login", { replace: true });
        }
      }
    };

    void loadSession();

    return () => {
      active = false;
    };
  }, [navigate]);

  const userName = useMemo(() => session?.user?.name ?? session?.user?.email ?? "Member", [session]);
  const userEmail = useMemo(() => session?.user?.email ?? "No email on file", [session]);

  const handleSignOut = async () => {
    setError(null);
    try {
      await signOut("/login");
    } catch (err) {
      console.error("Sign out failed", err);
      setError("We could not sign you out. Please retry.");
    }
  };

  if (status === "loading") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
        <div className="rounded-2xl bg-white px-6 py-4 shadow-md">
          <p className="text-sm text-slate-600">Loading your dashboard...</p>
        </div>
      </main>
    );
  }

  if (status !== "authenticated" || !session?.user) {
    return null;
  }

  return (
    <main className="min-h-screen bg-slate-100 px-4 py-10">
      <div className="mx-auto w-full max-w-3xl rounded-3xl bg-white p-8 shadow-xl sm:p-12">
        <div className="space-y-3">
          <span className="inline-flex items-center rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-emerald-700">
            Signed in
          </span>
          <h1 className="text-3xl font-semibold text-slate-900">Welcome, {userName}</h1>
          <p className="text-sm text-slate-500">You are signed in with {userEmail}.</p>
        </div>

        <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">
          <button
            type="button"
            className="rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white transition hover:bg-black"
            onClick={() => void handleSignOut()}
          >
            Sign out
          </button>
          {error && <p className="text-sm text-rose-600">{error}</p>}
        </div>
      </div>
    </main>
  );
}
