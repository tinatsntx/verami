import { useCallback, useEffect, useMemo, useState } from "react";

import { getVerificationStatus, startVerification, type VerificationStatusResponse } from "../../api/verification";
import { useIntakeWizard } from "../../hooks/useIntakeWizard";

function useOptionalIntakeWizard() {
  try {
    return useIntakeWizard();
  } catch (_error) {
    return null;
  }
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function Privacy() {
  const wizard = useOptionalIntakeWizard();
  const email = wizard?.draft.account.email?.trim() ?? "";

  const [consent, setConsent] = useState<boolean>(wizard?.draft.review.verificationConsent ?? false);
  const [status, setStatus] = useState<VerificationStatusResponse>(null);
  const [isStarting, setIsStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setConsent(wizard?.draft.review.verificationConsent ?? false);
  }, [wizard?.draft.review.verificationConsent]);

  const consentLabelId = useMemo(() => "verification-consent-toggle", []);
  const statusRegionId = useMemo(() => "verification-status", []);

  const handleToggle = useCallback(
    (value: boolean) => {
      setConsent(value);
      wizard?.updateDraft("review", { verificationConsent: value });
    },
    [wizard],
  );

  const pollStatus = useCallback(
    async (targetEmail: string) => {
      setError(null);
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const latest = await getVerificationStatus(targetEmail);
        setStatus(latest);
        if (!latest || latest.status !== "pending") {
          break;
        }
        await delay(1000);
      }
    },
    [],
  );

  const handleStart = useCallback(async () => {
    if (!email) return;
    setIsStarting(true);
    setError(null);
    try {
      await startVerification(email, "drivers_license");
      await pollStatus(email);
    } catch (err: any) {
      setError(typeof err?.message === "string" ? err.message : "Could not start verification");
    } finally {
      setIsStarting(false);
    }
  }, [email, pollStatus]);

  const canStart = consent && Boolean(email);

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-6 p-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold text-slate-900">Privacy & Verification</h1>
        <p className="text-sm text-slate-600">
          Control how Duet verifies your identity. We only run document checks when you opt in and never store the
          underlying media-only the status of the check.
        </p>
      </header>

      <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id={consentLabelId} className="text-lg font-medium text-slate-900">
              Allow document verification
            </h2>
            <p className="text-sm text-slate-600">
              Toggle on to enable concierge-led identity checks. You can turn this off at any time.
            </p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2" aria-labelledby={consentLabelId}>
            <input
              type="checkbox"
              className="h-5 w-5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              checked={consent}
              onChange={(event) => handleToggle(event.target.checked)}
            />
            <span className="text-sm text-slate-700">{consent ? "Enabled" : "Disabled"}</span>
          </label>
        </div>
        {!email && (
          <p className="mt-3 text-sm text-slate-500">
            Add an email in your intake profile before starting verification.
          </p>
        )}
        {error && (
          <p className="mt-3 text-sm text-red-600" role="alert">
            {error}
          </p>
        )}
        {canStart && (
          <div className="mt-4 flex items-center gap-3">
            <button
              type="button"
              onClick={handleStart}
              className="rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
              disabled={isStarting}
            >
              {isStarting ? "Starting..." : "Start verification"}
            </button>
            <div id={statusRegionId} aria-live="polite" className="text-sm text-slate-600">
              {status ? `Status: ${status.status}` : "No verification started yet."}
            </div>
          </div>
        )}
        {!canStart && consent && email && (
          <div id={statusRegionId} aria-live="polite" className="mt-4 text-sm text-slate-600">
            Verification status: {status ? status.status : "pending activation"}
          </div>
        )}
      </div>
    </section>
  );
}

