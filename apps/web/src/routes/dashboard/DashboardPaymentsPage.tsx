import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { fetchGodModeStatus, setGodModeTier, type GodModeStatus, type GodModeTier } from "../../api/dashboard";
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
  const [godMode, setGodMode] = useState<GodModeStatus | null>(null);
  const [godModeLoading, setGodModeLoading] = useState(true);
  const [godModeBusyTier, setGodModeBusyTier] = useState<GodModeTier | null>(null);
  const [godModeError, setGodModeError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) {
      setLoading(false);
      setGodModeLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setGodModeLoading(true);
    setError(null);
    setGodModeError(null);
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
    void fetchGodModeStatus()
      .then((payload) => {
        if (!active) return;
        setGodMode(payload);
      })
      .catch((err) => {
        console.error("god mode status fetch failed", err);
        if (active) {
          setGodMode(null);
          setGodModeError("Couldn’t load test controls right now.");
        }
      })
      .finally(() => {
        if (active) {
          setGodModeLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [userId]);

  const handleSetGodModeTier = async (tier: GodModeTier) => {
    if (!userId) return;
    setGodModeError(null);
    setGodModeBusyTier(tier);
    try {
      const next = await setGodModeTier(tier);
      setGodMode(next);
      const nextMembership = await fetchMembershipStatus(userId);
      setMembership(nextMembership);
    } catch (err) {
      console.error("god mode tier update failed", err);
      setGodModeError("Couldn’t switch tier right now.");
    } finally {
      setGodModeBusyTier(null);
    }
  };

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

        {godModeLoading ? <p className="mt-3 text-xs text-slate-500">Checking test controls…</p> : null}
        {godMode?.enabled ? (
          <div className="mt-4 rounded-md border border-amber-300 bg-amber-50 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-amber-900">God mode</p>
            <p className="mt-1 text-xs text-amber-800">Force tier for end-to-end testing.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {(["FREE_CORE", "FOUNDING", "MEMBER"] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => void handleSetGodModeTier(tier)}
                  disabled={godModeBusyTier !== null}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                    godMode?.tier === tier
                      ? "bg-amber-900 text-white"
                      : "border border-amber-400 bg-white text-amber-900 hover:bg-amber-100"
                  } disabled:cursor-not-allowed disabled:opacity-60`}
                >
                  {godModeBusyTier === tier ? "Switching…" : tier.replace("_", " ")}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {godModeError ? <p className="mt-3 text-xs text-rose-600">{godModeError}</p> : null}
      </article>
    </section>
  );
}
