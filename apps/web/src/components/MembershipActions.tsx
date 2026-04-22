import { useCallback, useEffect, useMemo, useState } from "react";

import {
  fetchMembershipPlans,
  startPaypalSubscription,
  type MembershipCheckoutTier,
  type MembershipPlanAvailability,
} from "../api/paypal";
import { HttpError } from "../api/http";
import { ensureBackendToken } from "../lib/authClient";
import { setMembershipSelection } from "../lib/postIntakeFlow";
import { useSession } from "../hooks/useSession";

const TRIAL_DAYS = 7;
const normalizeTrialDays = (value: number | undefined): number =>
  typeof value === "number" && Number.isFinite(value) ? value : TRIAL_DAYS;

type MembershipActionsProps = {
  freeSelected?: boolean;
  onChooseFreeCore?: () => void;
};

export function MembershipActions({ freeSelected = false, onChooseFreeCore }: MembershipActionsProps) {
  const { session } = useSession();
  const userId = session?.user?.id ?? null;
  const [startBusy, setStartBusy] = useState<MembershipCheckoutTier | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [plansLoading, setPlansLoading] = useState(true);
  const [plans, setPlans] = useState<{
    freeCore: MembershipPlanAvailability;
    tiers: MembershipPlanAvailability[];
    defaultTier: MembershipCheckoutTier;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!userId) {
      setPlans(null);
      setPlansError(null);
      setPlansLoading(false);
      return () => {
        cancelled = true;
      };
    }
    setPlansLoading(true);
    setPlansError(null);
    void fetchMembershipPlans()
      .then((next) => {
        if (cancelled) return;
        setPlans({
          freeCore: next.freeCore,
          tiers: next.tiers,
          defaultTier: next.defaultTier,
        });
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("membership plans error", err);
        setPlansError(err instanceof Error ? err.message : "Unable to load membership options.");
      })
      .finally(() => {
        if (!cancelled) {
          setPlansLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const redirectTo = useCallback((url: string) => {
    try {
      window.location.href = url;
    } catch {
      window.location.assign(url);
    }
  }, []);

  const handleStart = useCallback(
    async (tier: MembershipCheckoutTier) => {
      if (!userId) return;
      setError(null);
      setStartBusy(tier);
      try {
        setMembershipSelection(tier === "FOUNDING_VERIFIED" ? "FOUNDING" : "MEMBER");
        await ensureBackendToken();
        const { approveUrl } = await startPaypalSubscription(userId, tier);
        redirectTo(approveUrl);
      } catch (err) {
        console.error("paypal subscription error", err);
        setError(parsePaypalError(err) ?? "Unable to start membership right now.");
      } finally {
        setStartBusy(null);
      }
    },
    [redirectTo, userId],
  );

  const founding = useMemo(
    () => plans?.tiers.find((tier) => tier.tier === "FOUNDING_VERIFIED") ?? null,
    [plans?.tiers],
  );
  const verified = useMemo(
    () => plans?.tiers.find((tier) => tier.tier === "VERIFIED") ?? null,
    [plans?.tiers],
  );

  return (
    <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <div>
        <p className="text-sm font-semibold text-slate-900">Membership options</p>
        <p className="text-sm text-slate-600">
          Free Core stays open. Paid lanes increase match-drop cadence, queue priority, and concierge turnaround.
        </p>
        <p className="text-xs text-slate-500">
          Phone verification is required for everyone, and photo review or selfie checks can still be required on some accounts.
        </p>
        <p className="text-xs text-slate-500">PayPal handles billing approval outside Verami, then routes you back here.</p>
        <p className="text-xs text-slate-500">Date Stakes remains an optional trust feature, not a required fee.</p>
      </div>

      {plansLoading ? <p className="text-sm text-slate-500">Loading paid plan options…</p> : null}
      {plansError ? (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{plansError}</div>
      ) : null}

      {founding ? (
        <PaidTierCard
          title="Founding"
          subtitle="$7/month seat-capped pilot offer"
          badgeLabel="Founding"
          badgeClassName="bg-violet-50 text-violet-700"
          perks={[
            "Faster Match Drops",
            "Priority matching lane",
            "Up to 6 profile photos",
            "Founding badge",
            "Priority concierge review",
          ]}
          tier="FOUNDING_VERIFIED"
          trialDays={normalizeTrialDays(founding.trialDays)}
          available={Boolean(founding.available)}
          busy={startBusy === "FOUNDING_VERIFIED"}
          isDefault={plans?.defaultTier === "FOUNDING_VERIFIED"}
          seatCap={founding.seatCap}
          seatsRemaining={founding.seatsRemaining}
          onCheckout={handleStart}
        />
      ) : null}

      {verified ? (
        <PaidTierCard
          title="Member"
          subtitle="$19/month with a short free trial"
          badgeLabel="Member"
          badgeClassName="bg-emerald-50 text-emerald-700"
          perks={[
            "Fastest Match Drops",
            "Highest priority matching lane",
            "Up to 9 profile photos",
            "Member badge",
            "Priority concierge review",
          ]}
          tier="VERIFIED"
          trialDays={normalizeTrialDays(verified.trialDays)}
          available={Boolean(verified.available)}
          busy={startBusy === "VERIFIED"}
          isDefault={plans?.defaultTier === "VERIFIED"}
          onCheckout={handleStart}
        />
      ) : null}

      <article className="rounded-md border border-dashed border-slate-300 bg-slate-100/80 p-3 opacity-90">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold text-slate-700">Free Core</p>
            <span className="rounded-full bg-slate-300 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-700">
              Free
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-slate-300 px-2 py-0.5 text-xs font-semibold text-slate-700">$0</span>
            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-600">Starter</span>
          </div>
        </div>
        <p className="mt-1 text-sm text-slate-600">
          Finish onboarding, receive curated matches, and message once chat opens.
        </p>
        <p className="mt-1 text-xs text-slate-500">Standard match cadence, standard queue priority, and upgrade later if you want more speed.</p>
        <p className="mt-1 text-xs text-slate-500">Up to 3 profile photos.</p>
        <button
          type="button"
          onClick={() => {
            setMembershipSelection("FREE_CORE");
            onChooseFreeCore?.();
          }}
          className="mt-3 inline-flex w-full items-center justify-center rounded-md border border-slate-400 bg-white px-4 py-2 text-sm font-semibold text-slate-800 shadow-sm transition hover:border-slate-500 hover:bg-slate-50"
        >
          {freeSelected ? "Free Core selected" : "Choose Free Core"}
        </button>
      </article>

      {error ? (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>
      ) : null}

      {!userId ? (
        <p className="text-sm text-slate-500">Sign in to continue to PayPal.</p>
      ) : (
        <p className="text-xs text-slate-500">
          You&apos;ll be redirected to paypal.com. After approval, we confirm your membership automatically.
        </p>
      )}
    </div>
  );
}

function PaidTierCard(props: {
  title: string;
  subtitle: string;
  badgeLabel: string;
  badgeClassName: string;
  perks: string[];
  tier: MembershipCheckoutTier;
  trialDays: number;
  available: boolean;
  busy: boolean;
  isDefault?: boolean;
  seatCap?: number | null;
  seatsRemaining?: number | null;
  onCheckout: (tier: MembershipCheckoutTier) => void;
}) {
  const {
    title,
    subtitle,
    badgeLabel,
    badgeClassName,
    perks,
    tier,
    trialDays,
    available,
    busy,
    isDefault,
    seatCap,
    seatsRemaining,
    onCheckout,
  } = props;

  const seatText =
    typeof seatCap === "number" && typeof seatsRemaining === "number"
      ? `${seatsRemaining} of ${seatCap} seats left`
      : null;

  return (
    <article
      className={`rounded-md border bg-white p-3 shadow-sm ${
        isDefault ? "border-brand-300 ring-2 ring-brand-100" : "border-slate-200"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <p className="text-sm font-semibold text-slate-900">{title}</p>
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${badgeClassName}`}>
            {badgeLabel}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {isDefault ? (
            <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700">Recommended</span>
          ) : null}
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
              available ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"
            }`}
          >
            {available ? "Available" : "Unavailable"}
          </span>
        </div>
      </div>
      <p className="mt-1 text-sm text-slate-600">{subtitle}</p>
      <p className="mt-1 text-xs text-slate-500">{trialDays}-day free trial via PayPal.</p>
      {seatText ? <p className="mt-1 text-xs text-slate-500">{seatText}</p> : null}
      <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-600">
        {perks.map((perk) => (
          <li key={perk}>{perk}</li>
        ))}
      </ul>
      <button
        type="button"
        className="mt-3 inline-flex w-full items-center justify-center rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
        disabled={!available || busy}
        onClick={() => onCheckout(tier)}
      >
        {busy ? "Redirecting..." : available ? "Continue with PayPal" : "Not available"}
      </button>
    </article>
  );
}

function parsePaypalError(err: unknown): string | null {
  if (err instanceof HttpError && err.response) {
    if (err.response.status === 404) {
      return "We could not find your account. Please refresh.";
    }
    if (err.response.status === 500) {
      return "PayPal configuration is missing. Please try again later.";
    }
  }
  if (err instanceof Error && typeof err.message === "string" && err.message.trim().length) {
    return err.message;
  }
  return null;
}
