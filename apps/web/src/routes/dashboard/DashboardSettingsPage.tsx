import { useState } from "react";
import { Link } from "react-router-dom";

import { useAuthSession } from "../../hooks/useAuthSession";
import { CommunicationPreferences } from "../../components/CommunicationPreferences";

export function DashboardSettingsPage() {
  const { signOut } = useAuthSession();
  const [error, setError] = useState<string | null>(null);

  const handleSignOut = async () => {
    setError(null);
    try {
      await signOut("/login");
    } catch (err) {
      console.error("sign out failed", err);
      setError("We couldn’t sign you out right now.");
    }
  };

  return (
    <section className="space-y-4">
      <header className="rounded-3xl border border-white/70 bg-gradient-to-br from-[rgba(79,70,229,0.1)] via-white to-[rgba(255,107,87,0.12)] p-6 shadow-[0_20px_50px_rgba(15,23,42,0.09)]">
        <h1 className="text-2xl font-semibold text-slate-900">Settings</h1>
        <p className="text-sm text-slate-600">Manage account preferences and sign-in settings.</p>
      </header>

      <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
        <h2 className="text-lg font-semibold text-slate-900">Notifications</h2>
        <CommunicationPreferences />
      </article>

      <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
        <h2 className="text-lg font-semibold text-slate-900">Account actions</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link
            to="/dashboard/settings/credentials"
            className="inline-flex min-h-11 items-center rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:border-brand-600 hover:text-brand-600"
          >
            Trust & credentials
          </Link>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="min-h-11 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700 hover:border-rose-400"
          >
            Sign out
          </button>
        </div>
        {error ? <p className="mt-2 text-sm text-rose-600">{error}</p> : null}
      </article>
    </section>
  );
}
