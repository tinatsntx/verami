import { useCallback, useState } from "react";

import { startPaypalSubscription } from "../api/paypal";
import { HttpError } from "../api/http";
import { ensureBackendToken } from "../lib/authClient";
import { useSession } from "../hooks/useSession";

const TRIAL_DAYS = 7;

export function MembershipActions() {
  const { session } = useSession();
  const userId = session?.user?.id ?? null;
  const [startBusy, setStartBusy] = useState(false);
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
      await ensureBackendToken();
      const { approveUrl } = await startPaypalSubscription(userId);
      redirectTo(approveUrl);
    } catch (err) {
      console.error("paypal subscription error", err);
      setError(parsePaypalError(err) ?? "Unable to start membership right now.");
    } finally {
      setStartBusy(false);
    }
  }, [redirectTo, userId]);

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <div>
        <p className="text-sm font-semibold text-slate-900">Membership</p>
        <p className="text-sm text-slate-600">
          $19/month after a {TRIAL_DAYS}-day free trial. Checkout happens on PayPal; cards never touch our servers.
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
          className="inline-flex flex-1 items-center justify-center rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
          onClick={() => void handleStart()}
          disabled={!userId || startBusy}
        >
          {startBusy ? "Redirecting..." : "Continue with PayPal"}
        </button>
      </div>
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
