import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { fetchMembershipStatus } from "../../api/paypal";
import { useSession } from "../../hooks/useSession";

type MembershipSnapshot = Awaited<ReturnType<typeof fetchMembershipStatus>>;

function tierLabel(tier: "FREE" | "FOUNDING_VERIFIED" | "VERIFIED" | undefined): string {
  if (tier === "FOUNDING_VERIFIED") return "Founding";
  if (tier === "VERIFIED") return "Member";
  return "Free Core";
}

function tierPhotoLimit(tier: "FREE" | "FOUNDING_VERIFIED" | "VERIFIED" | undefined): number {
  if (tier === "FOUNDING_VERIFIED") return 6;
  if (tier === "VERIFIED") return 9;
  return 3;
}

export function DashboardPaymentsPage() {
  const { session } = useSession();
  const userId = session?.user?.id ?? null;
  const [membership, setMembership] = useState<MembershipSnapshot | null>(null);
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
    void fetchMembershipStatus(userId)
      .then((payload) => {
        if (!active) return;
        setMembership(payload);
      })
      .catch((err) => {
        console.error("membership status fetch failed", err);
        if (active) {
          setError("We couldn’t load membership right now.");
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
        <h1 className="text-2xl font-semibold text-slate-900">Membership &amp; payments</h1>
        <p className="text-sm text-slate-600">
          Core matching is active. Upgrade to a Member lane for priority and higher cadence.
        </p>
      </header>

      <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        {loading ? <p className="text-sm text-slate-600">Loading membership…</p> : null}
        {!loading && error ? <p className="text-sm text-rose-600">{error}</p> : null}
        {!loading && membership ? (
          <div className="space-y-1 text-sm text-slate-700">
            <p>Tier: {tierLabel(membership.tier)}</p>
            <p>Status: {membership.planStatus}</p>
            <p>Source: {membership.membershipSource ?? "n/a"}</p>
            <p>Profile photos: up to {tierPhotoLimit(membership.tier)}</p>
          </div>
        ) : null}

        <div className="mt-3 flex flex-wrap gap-2">
          <Link
            to="/membership"
            className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Manage membership
          </Link>
          <Link
            to="/stakes"
            className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-slate-400"
          >
            Date Stakes
          </Link>
        </div>
      </article>
    </section>
  );
}
