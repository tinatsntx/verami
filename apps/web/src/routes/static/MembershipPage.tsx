import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { getRcfaStatus } from "../../api/rcfa";
import { fetchMembershipStatus, type MembershipStatus } from "../../api/paypal";
import { MemberJourneyCard } from "../../components/member/MemberJourneyCard";
import { MembershipActions } from "../../components/MembershipActions";
import { FEATURE_RCFA_ENABLED } from "../../config/featureFlags";
import { useSession } from "../../hooks/useSession";
import { buildStaticMemberJourney } from "../../lib/memberJourney";
import { clearMembershipGateRequired, getMembershipSelection, setMembershipSelection } from "../../lib/postIntakeFlow";
import { hasCompletedRcfa } from "../../lib/rcfaGate";

const statusCopy: Record<MembershipStatus, { title: string; body: string; tone: "ok" | "warn" }> = {
  active_trial: {
    title: "Trial active",
    body: "Your PayPal subscription is live and the free trial is running.",
    tone: "ok",
  },
  active_paid: {
    title: "Membership active",
    body: "Billing is current on PayPal. Concierge is unlocked.",
    tone: "ok",
  },
  past_due: {
    title: "Payment issue",
    body: "PayPal reported a billing problem. Update the funding source and retry.",
    tone: "warn",
  },
  canceled: {
    title: "Canceled",
    body: "This PayPal subscription is canceled. Restart anytime.",
    tone: "warn",
  },
  inactive: {
    title: "Free Core",
    body: "Free Core keeps matching live. Paid lanes change speed, queue priority, and concierge priority, not your safety requirements.",
    tone: "warn",
  },
};

export function MembershipPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { session } = useSession();
  const userId = session?.user?.id ?? null;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [membership, setMembership] = useState<{
    planStatus: MembershipStatus;
    tier?: "FREE" | "FOUNDING_VERIFIED" | "VERIFIED";
    membershipSource?: "PAYPAL" | "FOUNDING" | "REFERRAL" | null;
    subscription: {
      id: string;
      status: string;
      planId: string | null;
      payerId: string | null;
      nextBillingTime: string | null;
      tier?: "FREE" | "FOUNDING_VERIFIED" | "VERIFIED";
      membershipSource?: "PAYPAL" | "FOUNDING" | "REFERRAL" | null;
    } | null;
  } | null>(null);
  const [rcfaGateStatus, setRcfaGateStatus] = useState<"checking" | "ready" | "blocked" | "error">("checking");

  const nextPath = useMemo(() => {
    const params = new URLSearchParams(location.search);
    const candidate = params.get("next");
    if (candidate && candidate.startsWith("/") && !candidate.startsWith("//")) {
      return candidate;
    }
    return "/dashboard";
  }, [location.search]);
  const shouldGateWithRcfa = FEATURE_RCFA_ENABLED && nextPath === "/results";
  const [freeSelected, setFreeSelected] = useState(() => getMembershipSelection() === "FREE_CORE");

  useEffect(() => {
    clearMembershipGateRequired();
  }, []);

  useEffect(() => {
    if (!membership) {
      return;
    }
    if (membership.tier === "FREE" || membership.planStatus === "inactive") {
      setFreeSelected(true);
      return;
    }
    setFreeSelected(false);
  }, [membership]);

  const handleChooseFreeCore = useCallback(() => {
    setMembershipSelection("FREE_CORE");
    clearMembershipGateRequired();
    setFreeSelected(true);
    navigate(nextPath, { replace: true });
  }, [navigate, nextPath]);

  useEffect(() => {
    let cancelled = false;
    if (!shouldGateWithRcfa) {
      setRcfaGateStatus("ready");
      return () => {
        cancelled = true;
      };
    }

    const runGate = async () => {
      setRcfaGateStatus("checking");
      try {
        const rcfaStatus = await getRcfaStatus();
        if (!hasCompletedRcfa(rcfaStatus.latest)) {
          if (cancelled) return;
          setRcfaGateStatus("blocked");
          navigate("/intake/rcfa", { replace: true });
          return;
        }
        if (!cancelled) {
          setRcfaGateStatus("ready");
        }
      } catch (error) {
        console.error("membership rcfa gate failed", error);
        if (!cancelled) {
          setRcfaGateStatus("error");
        }
      }
    };

    void runGate();
    return () => {
      cancelled = true;
    };
  }, [navigate, shouldGateWithRcfa]);

  useEffect(() => {
    const load = async () => {
      if (shouldGateWithRcfa && rcfaGateStatus !== "ready") {
        return;
      }
      if (!userId) {
        setMembership(null);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const result = await fetchMembershipStatus(userId);
        setMembership(result ?? null);
      } catch (err) {
        console.error("membership status error", err);
        setError(err instanceof Error ? err.message : "We could not load your membership. Please refresh.");
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [rcfaGateStatus, shouldGateWithRcfa, userId]);

  const planStatus: MembershipStatus = membership?.planStatus ?? "inactive";
  const status = useMemo(() => statusCopy[planStatus], [planStatus]);
  const nextBillingText = useMemo(() => {
    const ts = membership?.subscription?.nextBillingTime;
    if (!ts) return null;
    const parsed = new Date(ts);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toLocaleString();
  }, [membership]);
  const tierLabel = useMemo(() => {
    const tier = membership?.tier;
    if (tier === "FOUNDING_VERIFIED") return "Founding";
    if (tier === "VERIFIED") return "Member";
    return "Free Core";
  }, [membership?.tier]);
  const tierBadgeClassName = useMemo(() => {
    const tier = membership?.tier;
    if (tier === "FOUNDING_VERIFIED") {
      return "bg-violet-50 text-violet-700";
    }
    if (tier === "VERIFIED") {
      return "bg-emerald-50 text-emerald-700";
    }
    return "bg-slate-200 text-slate-700 ring-1 ring-slate-300";
  }, [membership?.tier]);
  const journeyModel = useMemo(
    () =>
      buildStaticMemberJourney({
        title: "Member journey",
        summary:
          "Membership sits after trust, profile signal, and curated intros. It speeds up the path toward real plans without replacing verification or safety controls.",
        currentStepId: "plans",
        completedStepIds: ["join", "verify", "profile", "matches"],
        attentionStepIds: ["plans"],
        nextAction: {
          label: nextPath.includes("/matches") || nextPath === "/results" ? "Continue to matches" : "Return to dashboard",
          detail:
            "Free Core stays available, so you can keep moving even if you skip a paid lane today.",
          href: nextPath,
        },
      }),
    [nextPath],
  );

  if (shouldGateWithRcfa && rcfaGateStatus === "checking") {
    return (
      <section className="mx-auto max-w-2xl space-y-3 px-4 py-10">
        <h1 className="text-2xl font-semibold text-slate-900">Preparing your membership options…</h1>
        <p className="text-sm text-slate-600">Checking RCFA completion before membership checkout.</p>
      </section>
    );
  }

  if (shouldGateWithRcfa && (rcfaGateStatus === "blocked" || rcfaGateStatus === "error")) {
    return (
      <section className="mx-auto max-w-2xl space-y-4 px-4 py-10">
        <h1 className="text-2xl font-semibold text-slate-900">Finish RCFA quick check-in first</h1>
        <p className="text-sm text-slate-600">
          RCFA quick check-in is required before membership and matchmaking so your first matches are calibrated.
        </p>
        <button
          type="button"
          onClick={() => navigate("/intake/rcfa", { replace: true })}
          className="inline-flex items-center justify-center rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-500"
        >
          Continue RCFA quick check-in
        </button>
      </section>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-10">
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-brand-600">Membership</p>
        <h1 className="text-3xl font-bold text-slate-900">Membership and planning lanes</h1>
        <p className="mt-2 text-base text-slate-600">
          Free Core keeps your profile, matches, and messaging path moving. Paid lanes are for people who want faster
          curated drops, higher queue priority, and quicker concierge handling.
        </p>
        <p className="mt-2 text-base text-slate-600">
          Phone verification is required for everyone, and photo review or selfie checks can still be required before
          some trust features unlock. Billing runs through PayPal, so cards never touch our servers. Need help?{" "}
          <a
            href="mailto:support@verami.app"
            className="font-semibold text-brand-600 underline-offset-2 hover:underline"
          >
            support@verami.app
          </a>
          .
        </p>
      </header>
      <MemberJourneyCard model={journeyModel} compact />
      <div className="grid gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Free Core</p>
          <p className="mt-1 text-sm font-semibold text-slate-900">Default starting lane</p>
          <p className="mt-1 text-xs text-slate-600">You can keep matching, messaging, and upgrading later without losing progress.</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Paid lanes</p>
          <p className="mt-1 text-sm font-semibold text-slate-900">Higher cadence, higher queue priority</p>
          <p className="mt-1 text-xs text-slate-600">Paid access changes speed and support priority, not your safety or verification requirements.</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Billing</p>
          <p className="mt-1 text-sm font-semibold text-slate-900">Handled in PayPal</p>
          <p className="mt-1 text-xs text-slate-600">You approve externally, then Verami confirms the lane status back here and routes you back into the product.</p>
        </div>
      </div>
      <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-slate-900">Status</p>
            <p className="text-sm text-slate-600">{status.body}</p>
          </div>
          <div className="flex flex-col items-end gap-2">
            <span
              className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${
                status.tone === "ok"
                  ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200"
                  : "bg-amber-50 text-amber-800 ring-1 ring-amber-200"
              }`}
            >
              {status.title}
            </span>
            <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${tierBadgeClassName}`}>
              {tierLabel}
            </span>
          </div>
        </div>
        {nextBillingText ? (
          <p className="text-xs text-slate-500">Next billing: {nextBillingText}</p>
        ) : null}
        {membership?.subscription ? (
          <p className="text-xs text-slate-500">
            PayPal subscription ID: <span className="font-mono">{membership.subscription.id}</span>
          </p>
        ) : null}
        {error ? (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>
        ) : null}
        {loading ? <p className="text-sm text-slate-500">Refreshing status…</p> : null}
        <div className="text-xs text-slate-500">
          Manage or cancel directly in PayPal:{" "}
          <a
            href="https://www.paypal.com/myaccount/autopay/"
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-brand-600 underline-offset-2 hover:underline"
          >
            paypal.com/myaccount/autopay
          </a>
        </div>
      </div>
      <MembershipActions freeSelected={freeSelected} onChooseFreeCore={handleChooseFreeCore} />
      <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
        <p className="mb-2">Ready to continue?</p>
        <p className="mb-3 text-xs text-slate-500">
          Free Core stays available even if you skip the paid lanes today, so this is a speed and support decision rather than a hard gate.
        </p>
        <Link
          to={nextPath}
          className="inline-flex rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-slate-800"
        >
          {nextPath.includes("/matches") || nextPath === "/results" ? "Continue to matches" : "Go to dashboard"}
        </Link>
      </div>
    </div>
  );
}
