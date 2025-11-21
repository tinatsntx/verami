import { useCallback, useState } from "react";
import * as paymentsConfig from "@duet/shared/config/payments";

import { createCheckoutSession, createPortalSession } from "../api/stripe";
import { HttpError } from "../api/http";
import { useSession } from "../hooks/useSession";

export function MembershipActions() {
  const { session } = useSession();
  const userId = session?.user?.id ?? null;
  const [startBusy, setStartBusy] = useState(false);
  const [portalBusy, setPortalBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const redirectTo = useCallback((url: string) => {
    try {
      window.location.href = url;
    } catch {
      window.location.assign(url);
    }
  }, []);

  const handleStart = useCallback(async () => {
    if (!userId) return;
    setError(null);
    setStartBusy(true);
    try {
      const url = await createCheckoutSession(userId);
      redirectTo(url);
    } catch (err) {
      console.error("checkout session error", err);
      setError(parseStripeError(err) ?? "Unable to start membership right now.");
    } finally {
      setStartBusy(false);
    }
  }, [redirectTo, userId]);

  const handlePortal = useCallback(async () => {
    if (!userId) return;
    setError(null);
    setPortalBusy(true);
    try {
      const url = await createPortalSession(userId);
      redirectTo(url);
    } catch (err) {
      console.error("billing portal session error", err);
      setError(parseStripeError(err) ?? "Billing portal is unavailable.");
    } finally {
      setPortalBusy(false);
    }
  }, [redirectTo, userId]);

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <div>
        <p className="text-sm font-semibold text-slate-900">Membership</p>
        <p className="text-sm text-slate-600">
          $19/month after a {paymentsConfig.TRIAL_DAYS}-day free trial. Cancel anytime in the Stripe-hosted billing
          portal—cards never hit Duet&rsquo;s servers.
        </p>
      </div>
      {error ? (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      ) : null}
      <div className="flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          className="inline-flex flex-1 items-center justify-center rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
          onClick={() => void handleStart()}
          disabled={!userId || startBusy}
        >
          {startBusy ? "Redirecting..." : "Start membership"}
        </button>
        <button
          type="button"
          className="inline-flex flex-1 items-center justify-center rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 shadow-sm transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          onClick={() => void handlePortal()}
          disabled={!userId || portalBusy}
        >
          {portalBusy ? "Opening portal..." : "Manage billing"}
        </button>
      </div>
      {!userId ? (
        <p className="text-sm text-slate-500">Sign in to continue to Stripe Checkout.</p>
      ) : null}
    </div>
  );
}

function parseStripeError(err: unknown): string | null {
  if (err instanceof Error) {
    if (err instanceof HttpError && err.response) {
      if (err.response.status === 404) {
        return "We could not find your account. Please refresh.";
      }
      if (err.response.status === 400) {
        return "Membership isn’t available yet. Start a checkout session first.";
      }
    }
    if (typeof err.message === "string" && err.message.trim().length) {
      return err.message;
    }
  }
  return null;
}
