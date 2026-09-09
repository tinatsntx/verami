import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { fetchGodModeStatus, setGodModeTier, type GodModeStatus, type GodModeTier } from "../../api/dashboard";
import { fetchMembershipStatus } from "../../api/paypal";
import { MemberJourneyCard } from "../../components/member/MemberJourneyCard";
import { useSession } from "../../hooks/useSession";
import { buildStaticMemberJourney } from "../../lib/memberJourney";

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
  const journeyModel = buildStaticMemberJourney({
    title: "Member journey",
    summary:
      "Payments and Date Stakes belong at the planning stage. They help warm conversations move forward, but they do not replace trust checks or curated fit.",
    currentStepId: "plans",
    completedStepIds: ["join", "verify", "profile", "matches"],
    attentionStepIds: ["plans"],
    nextAction: {
      label: "Open Date Stakes",
      detail: "Use stakes only once a conversation is warm enough to move toward a real plan.",
        href: "/dashboard/stakes",
    },
  });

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
      <header className="rounded-3xl border border-white/70 bg-gradient-to-br from-[rgba(79,70,229,0.1)] via-white to-[rgba(255,107,87,0.12)] p-6 shadow-[0_20px_50px_rgba(15,23,42,0.09)]">
        <h1 className="text-2xl font-semibold text-slate-900">Membership &amp; payments</h1>
        <p className="text-sm text-slate-600">
          Free Core keeps the product moving. Paid lanes change cadence and queue priority, while Date Stakes remain an optional planning tool.
        </p>
      </header>

      <MemberJourneyCard model={journeyModel} compact />

      <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
        {loading ? <p className="text-sm text-slate-600">Loading membership…</p> : null}
        {!loading && error ? <p className="text-sm text-rose-600">{error}</p> : null}
        {!loading && membership ? (
          <div className="space-y-2 text-sm text-slate-700">
            <p className="font-semibold text-slate-900">Current lane: {tierLabel(membership.tier)}</p>
            <p>Status: {membership.planStatus}</p>
            <p>Billing source: {membership.membershipSource ?? "n/a"}</p>
            <p>Profile photos included: up to {tierPhotoLimit(membership.tier)}</p>
            <p className="text-xs text-slate-500">
              Paid lanes affect speed and support priority. They do not remove verification or safety steps.
            </p>
          </div>
        ) : null}

        <div className="mt-3 flex flex-wrap gap-2">
          <Link
            to="/membership"
            className="rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95"
          >
            Manage membership
          </Link>
          <Link
              to="/dashboard/stakes"
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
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
