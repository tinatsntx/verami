import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { fetchIdentityStatus, type IdentityStatusResponse } from "../../api/identity";
import { useSession } from "../../hooks/useSession";

function toLabel(value: string): string {
  return value.replace(/_/g, " ");
}

export function DashboardVerificationPage() {
  const { session } = useSession();
  const userId = session?.user?.id ?? null;
  const [status, setStatus] = useState<IdentityStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    void fetchIdentityStatus(userId)
      .then((payload) => {
        if (!active) return;
        setStatus(payload);
      })
      .catch((err) => {
        console.error("verification status fetch failed", err);
        if (active) {
          setError("We couldn’t load verification status.");
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [userId]);

  return (
    <section className="space-y-4">
      <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h1 className="text-2xl font-semibold text-slate-900">Verification &amp; Safety</h1>
        <p className="text-sm text-slate-600">
          Safety Verification is required for everyone (phone + selfie).
        </p>
      </header>

      <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        {loading ? <p className="text-sm text-slate-600">Loading verification status…</p> : null}
        {!loading && error ? <p className="text-sm text-rose-600">{error}</p> : null}
        {!loading && status ? (
          <div className="space-y-2 text-sm text-slate-700">
            <p>Phone: {status.phoneVerified ? "Verified" : "Not verified"}</p>
            <p>Selfie: {toLabel(status.selfieStatus)}</p>
            {status.ageGate?.enabled ? <p>Age gate: {status.ageGate.bucket ?? "pending"}</p> : null}
            {status.idAgeCheck?.enabled ? <p>ID age check: {toLabel(status.idAgeCheck.status)}</p> : null}
          </div>
        ) : null}

        <div className="mt-3 flex flex-wrap gap-2">
          <Link
            to="/intake/media"
            className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Update verification
          </Link>
          <Link
            to="/settings/credentials"
            className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-slate-400"
          >
            Trust & credentials
          </Link>
        </div>
      </article>
    </section>
  );
}
