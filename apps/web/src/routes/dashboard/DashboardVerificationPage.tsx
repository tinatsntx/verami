import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { fetchIdentityStatus, type IdentityStatusResponse } from "../../api/identity";
import { fetchDashboardSummary } from "../../api/dashboard";
import { useSession } from "../../hooks/useSession";

function toLabel(value: string): string {
  return value.replace(/_/g, " ");
}

export function DashboardVerificationPage() {
  const { session } = useSession();
  const userId = session?.user?.id ?? null;
  const [status, setStatus] = useState<IdentityStatusResponse | null>(null);
  const [dashboardPhoneVerified, setDashboardPhoneVerified] = useState<boolean | null>(null);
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
    void Promise.allSettled([fetchIdentityStatus(userId), fetchDashboardSummary()])
      .then((results) => {
        if (!active) {
          return;
        }
        const [identityResult, dashboardResult] = results;

        if (identityResult.status === "fulfilled") {
          setStatus(identityResult.value);
        } else {
          console.error("verification status fetch failed", identityResult.reason);
          setStatus(null);
        }

        if (dashboardResult.status === "fulfilled") {
          setDashboardPhoneVerified(Boolean(dashboardResult.value.verification.phoneVerified));
        } else {
          console.error("dashboard summary fetch failed", dashboardResult.reason);
          setDashboardPhoneVerified(null);
        }

        if (identityResult.status === "rejected" && dashboardResult.status === "rejected") {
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

  const phoneVerified = dashboardPhoneVerified ?? status?.phoneVerified ?? false;

  return (
    <section className="space-y-4">
      <header className="rounded-3xl border border-white/70 bg-gradient-to-br from-[rgba(79,70,229,0.1)] via-white to-[rgba(255,107,87,0.12)] p-6 shadow-[0_20px_50px_rgba(15,23,42,0.09)]">
        <h1 className="text-2xl font-semibold text-slate-900">Verification &amp; Safety</h1>
        <p className="text-sm text-slate-600">
          Safety Verification is required for everyone (phone + selfie).
        </p>
      </header>

      <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
        {loading ? <p className="text-sm text-slate-600">Loading verification status…</p> : null}
        {!loading && error ? <p className="text-sm text-rose-600">{error}</p> : null}
        {!loading && (status || dashboardPhoneVerified !== null) ? (
          <div className="space-y-2 text-sm text-slate-700">
            <p>Phone: {phoneVerified ? "Verified" : "Not verified"}</p>
            <p>Selfie: {toLabel(status?.selfieStatus ?? "none")}</p>
            {status?.ageGate?.enabled ? <p>Age gate: {status.ageGate.bucket ?? "pending"}</p> : null}
            {status?.idAgeCheck?.enabled ? <p>ID age check: {toLabel(status.idAgeCheck.status)}</p> : null}
          </div>
        ) : null}

        <div className="mt-3 flex flex-wrap gap-2">
          <Link
            to="/intake/media"
            className="rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95"
          >
            Update verification
          </Link>
          <Link
            to="/settings/credentials"
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
          >
            Trust & credentials
          </Link>
        </div>
      </article>
    </section>
  );
}
