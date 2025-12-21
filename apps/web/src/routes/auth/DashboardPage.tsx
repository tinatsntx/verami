import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useAuthSession } from "../../hooks/useAuthSession";
import { fetchIntakeStatus, type IntakeStatus } from "../../api/intakeStatus";
import { clearLocalIntakeDraft, clearLocalIntakeStatus } from "../../api/intakeStorage";

export function DashboardPage() {
  const navigate = useNavigate();
  const { session, loading, signOut } = useAuthSession();
  const [error, setError] = useState<string | null>(null);
  const [intakeStatus, setIntakeStatus] = useState<IntakeStatus | null>(null);
  const [intakeLoading, setIntakeLoading] = useState(false);

  useEffect(() => {
    if (!session?.user) {
      return;
    }
    let active = true;
    const loadStatus = async () => {
      setIntakeLoading(true);
      try {
        const status = await fetchIntakeStatus({
          userId: session.user?.id ?? null,
          email: session.user?.email ?? null,
        });
        if (active) {
          setIntakeStatus(status);
        }
      } catch (err) {
        console.error("Failed to load intake status", err);
      } finally {
        if (active) {
          setIntakeLoading(false);
        }
      }
    };
    void loadStatus();
    return () => {
      active = false;
    };
  }, [session?.user?.email, session?.user?.id]);

  const userName = useMemo(() => session?.user?.name ?? session?.user?.email ?? "Member", [session]);
  const userEmail = useMemo(() => session?.user?.email ?? "No email on file", [session]);
  const avatarUrl = session?.user?.image ?? null;

  const handleSignOut = async () => {
    setError(null);
    try {
      await signOut("/login");
    } catch (err) {
      console.error("Sign out failed", err);
      setError("We could not sign you out. Please retry.");
    }
  };

  const handleContinue = () => {
    const nextPath = intakeStatus?.nextStepPath ?? "/intake/account";
    navigate(nextPath);
  };

  const handleRestart = () => {
    clearLocalIntakeDraft(session?.user?.id ?? null, session?.user?.email ?? null);
    clearLocalIntakeStatus(session?.user?.id ?? null, session?.user?.email ?? null);
    navigate("/intake/account");
  };

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
        <div className="rounded-2xl bg-white px-6 py-4 shadow-md">
          <p className="text-sm text-slate-600">Loading your dashboard...</p>
        </div>
      </main>
    );
  }

  if (!session?.user) {
    return null;
  }

  const progressPercent = intakeStatus?.progressPercent ?? 0;
  const statusLabel = intakeStatus?.statusLabel ?? "Not started";

  return (
    <main className="min-h-screen bg-slate-100 px-4 py-10">
      <div className="mx-auto w-full max-w-3xl rounded-3xl bg-white p-8 shadow-xl sm:p-12">
        <div className="flex flex-wrap items-center gap-4">
          {avatarUrl ? (
            <img src={avatarUrl} alt="" className="h-14 w-14 rounded-full object-cover" />
          ) : (
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-slate-900 text-lg font-semibold text-white">
              {(userName || "V").trim().charAt(0).toUpperCase()}
            </div>
          )}
          <div className="space-y-2">
            <span className="inline-flex items-center rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-emerald-700">
              Signed in
            </span>
            <h1 className="text-3xl font-semibold text-slate-900">Welcome, {userName}</h1>
            <p className="text-sm text-slate-500">You are signed in with {userEmail}.</p>
          </div>
        </div>

        <div className="mt-8 rounded-2xl border border-slate-200 bg-slate-50 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Intake status</p>
              <p className="text-lg font-semibold text-slate-900">{statusLabel}</p>
              <p className="text-sm text-slate-500">{progressPercent}% complete</p>
            </div>
            {intakeLoading && <p className="text-xs text-slate-400">Refreshing progress...</p>}
          </div>
          <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-white">
            <div className="h-2 rounded-full bg-emerald-500" style={{ width: `${progressPercent}%` }} />
          </div>
        </div>

        <div className="mt-8 flex flex-wrap gap-3">
          <button
            type="button"
            className="rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white transition hover:bg-black"
            onClick={handleContinue}
          >
            Continue intake
          </button>
          <button
            type="button"
            className="rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:border-slate-300"
            onClick={handleRestart}
          >
            Restart intake
          </button>
          <button
            type="button"
            className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-3 text-sm font-semibold text-rose-600 transition hover:border-rose-300"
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
