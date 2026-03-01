import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { fetchDashboardSummary, type DashboardSummary } from "../../api/dashboard";

type FocusItem = {
  key: string;
  title: string;
  detail: string;
  ctaLabel: string;
  ctaPath: string;
};

function toRelative(nextIso: string | null): string | null {
  if (!nextIso) return null;
  const next = new Date(nextIso);
  if (Number.isNaN(next.getTime())) return null;
  const diffMs = next.getTime() - Date.now();
  if (diffMs <= 0) return "now";
  const minutes = Math.ceil(diffMs / (1000 * 60));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.ceil(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.ceil(hours / 24);
  return `${days}d`;
}

function buildFocusItems(summary: DashboardSummary): FocusItem[] {
  const items: FocusItem[] = [];
  if (summary.intake.status !== "submitted") {
    items.push({
      key: "intake",
      title: "Continue profile setup",
      detail: "Finish intake to unlock better match quality.",
      ctaLabel: "Continue profile setup",
      ctaPath: "/intake/account",
    });
  }

  if (!summary.verification.phoneVerified) {
    items.push({
      key: "phone",
      title: "Verify phone",
      detail: "Phone verification is required for account safety.",
      ctaLabel: "Verify phone",
      ctaPath: "/dashboard/verification",
    });
  }

  if (summary.verification.selfieStatus !== "approved") {
    items.push({
      key: "selfie",
      title: "Upload selfie",
      detail: "Selfie verification helps keep the community 18+.",
      ctaLabel: "Upload selfie",
      ctaPath: "/dashboard/verification",
    });
  }

  if (summary.counts.unreadMessages > 0) {
    items.push({
      key: "messages",
      title: "Review new messages",
      detail: `${summary.counts.unreadMessages} conversation${summary.counts.unreadMessages === 1 ? "" : "s"} need your reply.`,
      ctaLabel: "Open messages",
      ctaPath: "/dashboard/messages",
    });
  }

  if (summary.membership.tier === "FREE_CORE") {
    items.push({
      key: "membership",
      title: "Review member lanes",
      detail: "Faster Match Drops are available in Member lanes.",
      ctaLabel: "View membership",
      ctaPath: "/dashboard/payments",
    });
  }

  return items.slice(0, 3);
}

function readinessLabel(percent: number): string {
  if (percent >= 90) return "Near complete";
  if (percent >= 60) return "In progress";
  if (percent >= 25) return "Getting started";
  return "Not started";
}

export function DashboardOverviewPage() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeMessageTab, setActiveMessageTab] = useState<"concierge" | "matches">("concierge");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void fetchDashboardSummary()
      .then((payload) => {
        if (!active) return;
        setSummary(payload);
      })
      .catch((err) => {
        if (!active) return;
        console.error("dashboard summary fetch failed", err);
        setError("We couldn’t load your account hub right now.");
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const focusItems = useMemo(() => (summary ? buildFocusItems(summary) : []), [summary]);

  if (loading) {
    return (
      <section className="space-y-4">
        <div className="h-20 animate-pulse rounded-3xl bg-slate-200" />
        <div className="h-32 animate-pulse rounded-3xl bg-slate-200" />
        <div className="h-32 animate-pulse rounded-3xl bg-slate-200" />
      </section>
    );
  }

  if (!summary) {
    return (
      <section className="rounded-3xl border border-rose-200 bg-rose-50 p-5">
        <h1 className="text-xl font-semibold text-rose-900">Your Verami Hub</h1>
        <p className="mt-2 text-sm text-rose-700">{error ?? "We couldn’t load this page."}</p>
      </section>
    );
  }

  const snapshot = summary.profile.snapshotSummary;
  const conciergePreview = summary.messages.concierge?.lastMessage?.text ?? "No concierge messages yet.";
  const firstMatchPreview = summary.messages.matches[0];

  return (
    <section className="space-y-4">
      <header className="rounded-3xl border border-white/70 bg-gradient-to-br from-[rgba(79,70,229,0.1)] via-white to-[rgba(255,107,87,0.12)] p-6 shadow-[0_20px_50px_rgba(15,23,42,0.09)]">
        <p className="text-sm font-semibold uppercase tracking-wide text-[var(--verami-color-primary)]">Account Home</p>
        <h1 className="text-2xl font-semibold text-slate-900">Your Verami Hub</h1>
        <p className="text-sm text-slate-600">
          Everything you need to date intentionally—profile, matches, messages, and help.
        </p>
      </header>

      <section className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Today&apos;s Focus</h2>
            <p className="text-sm text-slate-600">Finish what matters most for better matches.</p>
          </div>
        </div>
        <div className="space-y-3">
          {focusItems.length ? (
            focusItems.map((item) => (
              <div key={item.key} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <p className="text-sm font-semibold text-slate-900">{item.title}</p>
                <p className="mt-1 text-xs text-slate-600">{item.detail}</p>
                <Link
                  to={item.ctaPath}
                  className="mt-2 inline-flex rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95"
                >
                  {item.ctaLabel}
                </Link>
              </div>
            ))
          ) : (
            <p className="text-sm text-slate-600">You’re up to date. Message concierge or review your latest matches.</p>
          )}
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Profile readiness</h2>
              <p className="text-sm text-slate-600">
                This grows as you answer higher-signal questions. You’re always in control.
              </p>
            </div>
            <span className="rounded-full bg-[var(--verami-color-primary)] px-3 py-1 text-xs font-semibold text-white">
              {summary.profileReadinessPercent}%
            </span>
          </div>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-2 rounded-full bg-[var(--verami-color-primary)]"
              style={{ width: `${summary.profileReadinessPercent}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-500">{readinessLabel(summary.profileReadinessPercent)}</p>
          <div className="mt-3 space-y-1 text-sm text-slate-700">
            <p>Intent: {snapshot.relationshipIntent ?? "Not set"}</p>
            <p>
              Age range:{" "}
              {snapshot.ageRange ? `${snapshot.ageRange.min ?? "?"}–${snapshot.ageRange.max ?? "?"}` : "Not set"}
            </p>
            <p>Distance: {snapshot.distanceKm != null ? `${snapshot.distanceKm} km` : "Not set"}</p>
            <p>Dealbreakers: {snapshot.dealbreakers.length}</p>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link
              to="/dashboard/profile"
              className="rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95"
            >
              Edit profile
            </Link>
            <Link
              to="/intake/account"
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
            >
              Resume profile setup
            </Link>
          </div>
        </article>

        <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
          <h2 className="text-lg font-semibold text-slate-900">Messages</h2>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                activeMessageTab === "concierge"
                  ? "bg-[var(--verami-color-primary)] text-white"
                  : "bg-slate-100 text-slate-700"
              }`}
              onClick={() => setActiveMessageTab("concierge")}
            >
              Concierge
            </button>
            <button
              type="button"
              className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                activeMessageTab === "matches"
                  ? "bg-[var(--verami-color-primary)] text-white"
                  : "bg-slate-100 text-slate-700"
              }`}
              onClick={() => setActiveMessageTab("matches")}
            >
              Matches ({summary.counts.unreadMessages})
            </button>
          </div>
          <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
            {activeMessageTab === "concierge"
              ? conciergePreview
              : firstMatchPreview?.lastMessage?.text ?? "No match messages yet. They appear after a mutual chat opens."}
          </div>
          <Link
            to="/dashboard/messages"
            className="mt-3 inline-flex rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95"
          >
            Message Concierge
          </Link>
        </article>
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
          <h2 className="text-base font-semibold text-slate-900">Matches</h2>
          <p className="mt-1 text-sm text-slate-600">Your batch is refreshed on your match cadence.</p>
          <p className="mt-3 text-sm text-slate-700">Open chats: {summary.messages.matches.length}</p>
          <p className="text-sm text-slate-700">Pending intros: {summary.counts.newMatches}</p>
          {summary.matchDrop?.nextDropAt ? (
            <p className="mt-1 text-xs text-slate-500">Next drop: {toRelative(summary.matchDrop.nextDropAt)}</p>
          ) : null}
          <Link
            to="/dashboard/matches"
            className="mt-3 inline-flex rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95"
          >
            Review matches
          </Link>
        </article>

        <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
          <h2 className="text-base font-semibold text-slate-900">Verification &amp; Safety</h2>
          <p className="mt-2 text-sm text-slate-700">
            Phone: {summary.verification.phoneVerified ? "Verified" : "Not verified"}
          </p>
          <p className="text-sm text-slate-700">Selfie: {summary.verification.selfieStatus}</p>
          <Link
            to="/dashboard/verification"
            className="mt-3 inline-flex rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
          >
            Manage verification
          </Link>
        </article>

        <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
          <h2 className="text-base font-semibold text-slate-900">Membership &amp; Date Stakes</h2>
          <p className="mt-2 text-sm text-slate-700">Tier: {summary.membership.tier.replace("_", " ")}</p>
          <p className="text-sm text-slate-700">Status: {summary.membership.status}</p>
          <p className="text-sm text-slate-700">
            Date Stakes: {summary.dateStakes.activeCount} active, {summary.dateStakes.pendingCount} pending
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link
              to="/dashboard/stakes"
              className="inline-flex rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95"
            >
              Open Date Stakes
            </Link>
            <Link
              to="/dashboard/payments"
              className="inline-flex rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
            >
              Review plans
            </Link>
          </div>
        </article>
      </section>
    </section>
  );
}
