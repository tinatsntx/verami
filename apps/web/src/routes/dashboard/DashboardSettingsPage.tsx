import { useState } from "react";
import { Link } from "react-router-dom";

import { useAuthSession } from "../../hooks/useAuthSession";

export function DashboardSettingsPage() {
  const { signOut } = useAuthSession();
  const [emailNotices, setEmailNotices] = useState(true);
  const [smsNotices, setSmsNotices] = useState(true);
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
      <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h1 className="text-2xl font-semibold text-slate-900">Settings</h1>
        <p className="text-sm text-slate-600">Manage account preferences and sign-in settings.</p>
      </header>

      <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">Notifications</h2>
        <div className="mt-3 space-y-2">
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={emailNotices} onChange={(event) => setEmailNotices(event.target.checked)} />
            Email notifications
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={smsNotices} onChange={(event) => setSmsNotices(event.target.checked)} />
            SMS notifications
          </label>
        </div>
      </article>

      <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">Account actions</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link
            to="/dashboard/settings/credentials"
            className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-slate-400"
          >
            Trust & credentials
          </Link>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="rounded-md border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:border-rose-400"
          >
            Sign out
          </button>
        </div>
        {error ? <p className="mt-2 text-sm text-rose-600">{error}</p> : null}
      </article>
    </section>
  );
}
