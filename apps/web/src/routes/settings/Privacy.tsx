import { useCallback, useEffect, useMemo, useState } from "react";

import { getVerificationStatus, startVerification, type VerificationStatusResponse } from "../../api/verification";
import { useIntakeWizard } from "../../hooks/useIntakeWizard";
import {
  cancelAccountDeletion,
  fetchAccountDeletionState,
  fetchDataExportStatus,
  issueDeletionReauth,
  requestAccountDeletion,
  requestDataExport,
  downloadDataExport,
  type AccountDeletionState,
  type AccountDeletionPhase,
  type DataExportStatus
} from "../../api/accountDeletion";
import { HttpError } from "../../api/http";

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
    <>
      <section className="mx-auto flex max-w-2xl flex-col gap-6 p-6">
        <header className="space-y-2">
          <h1 className="text-2xl font-semibold text-slate-900">Privacy & Verification</h1>
          <p className="text-sm text-slate-600">
            Control how Verami verifies your identity. Document checks are optional and may use uploaded ID/selfie media
            for 18+ review and authenticity checks. Raw verification media is removed on a retention schedule while
            limited status and audit metadata can remain.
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
      <DangerZoneCard />
    </>
  );
}

const phaseDescriptions: Record<string, string> = {
  none: "No deletion scheduled",
  scheduled: "Deletion is scheduled after the grace period.",
  pending: "Deletion is eligible to begin soon.",
  in_progress: "We are currently erasing your data.",
  complete: "Your account has been deleted.",
  blocked: "We could not complete your deletion. Please contact support so we can finish it.",
  cancelled: "Deletion was cancelled.",
};

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

function formatDate(value?: string) {
  if (!value) return null;
  try {
    return dateFormatter.format(new Date(value));
  } catch {
    return value;
  }
}

function DangerZoneCard() {
  const [state, setState] = useState<AccountDeletionState | null>(null);
  const [featureEnabled, setFeatureEnabled] = useState(true);
  const [, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialogMode, setDialogMode] = useState<"request" | "cancel" | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [reason, setReason] = useState("");
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [exportStatus, setExportStatus] = useState<DataExportStatus | null>(null);
  const [exportLoading, setExportLoading] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [next, exportInfo] = await Promise.all([
        fetchAccountDeletionState(),
        fetchDataExportStatus()
      ]);
      setState(next);
      setExportStatus(exportInfo);
      setFeatureEnabled(true);
    } catch (err) {
      if (err instanceof HttpError && err.response.status === 403) {
        setFeatureEnabled(false);
        setState(null);
        return;
      }
      setError("Could not load account deletion status.");
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const closeDialog = () => {
    setDialogMode(null);
    setConfirmText("");
    setReason("");
    setSubmitting(false);
    setActionError(null);
  };

  const openDialog = (mode: "request" | "cancel") => {
    setDialogMode(mode);
    setConfirmText("");
    setReason("");
    setActionError(null);
  };

  const handleConfirm = useCallback(async () => {
    if (!dialogMode) return;
    setSubmitting(true);
    setActionError(null);
    try {
      const proof = await issueDeletionReauth({
        confirmText: dialogMode === "request" ? confirmText.trim() : undefined,
        password: password || undefined,
        totp: totp || undefined,
        intent: dialogMode === "request" ? "deletion" : "cancel_deletion"
      });
      const next =
        dialogMode === "request"
          ? await requestAccountDeletion({ reason: reason.trim() || undefined }, proof)
          : await cancelAccountDeletion(proof);
      setState(next);
      closeDialog();
    } catch (err) {
      if (err instanceof HttpError) {
        const message =
          err.response.status === 403
            ? "Account deletion is disabled right now."
            : err.response.status === 428
              ? "Please try re-confirming again."
              : err.response.status === 401
                ? "Enter your password or 2FA code to continue."
                : "Could not process your request.";
        setActionError(message);
      } else {
        setActionError("Could not process your request.");
      }
    } finally {
      setSubmitting(false);
    }
  }, [dialogMode, confirmText, password, totp, reason]);

  const handleExportRequest = useCallback(async () => {
    setExportLoading(true);
    setExportError(null);
    try {
      const proof = await issueDeletionReauth({
        password: password || undefined,
        totp: totp || undefined,
        intent: "export"
      });
      const summary = await requestDataExport(proof);
      setExportStatus(summary);
    } catch (err) {
      if (err instanceof HttpError && err.response.status === 401) {
        setExportError("Please confirm your password or 2FA code.");
      } else {
        setExportError("Could not start your export. Try again.");
      }
    } finally {
      setExportLoading(false);
    }
  }, [password, totp]);

  const handleExportDownload = useCallback(async () => {
    if (!exportStatus?.downloadToken) return;
    try {
      const blob = await downloadDataExport(exportStatus.downloadToken);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "verami-account-export.json";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch {
      setExportError("Could not download your export.");
    }
  }, [exportStatus?.downloadToken]);

  if (!featureEnabled) {
    return null;
  }

  const statusLabel = state?.phase ? phaseDescriptions[state.phase] ?? state.phase : phaseDescriptions.none;
  const deletionScheduled = Boolean(state?.executableAt && state.phase === "scheduled");
  const canRequest = !state || ["none", "cancelled", "complete", "blocked"].includes(state.phase);
  const canCancel = state ? ["pending", "scheduled"].includes(state.phase) : false;
  const holdActive = Boolean(state?.holdActive);
  const billingBlocked = Boolean(state && state.billingStatus && state.billingStatus !== "paid");
  const actionDisabled = holdActive || billingBlocked;
  const disableConfirm =
    dialogMode === "request" ? confirmText.trim().toUpperCase() !== "DELETE" || actionDisabled : actionDisabled;

  return (
    <section className="mx-auto mt-0 flex max-w-2xl flex-col gap-4 p-6">
      {state?.phase && state.phase !== "none" && <DeletionStatusBanner phase={state.phase} />}
      <div className="rounded-lg border border-red-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-2">
          <h2 className="text-xl font-semibold text-red-700">Danger zone</h2>
          <p className="text-sm text-slate-600">
            Request a permanent deletion of your Verami account. We schedule deletions after a {state?.gracePeriodHours ?? 0} hour
            grace period so you have time to cancel if this was accidental.
          </p>
        </div>
        <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 p-3">
          <p className="text-sm font-medium text-slate-800">Current status</p>
          <p className="text-sm text-slate-600">{statusLabel}</p>
          {deletionScheduled && (
            <p className="text-sm text-slate-600">
              Scheduled for <span className="font-medium text-slate-900">{formatDate(state?.executableAt)}</span>
            </p>
          )}
          {state?.phase === "in_progress" && (
            <p className="text-sm text-slate-600">We are processing your deletion now. This may take a few minutes.</p>
          )}
          {state?.postponement && (
            <p className="text-sm text-slate-600">
              Your deletion is waiting for an open Date Stake to be settled. It will finish automatically once it is.
            </p>
          )}
        </div>
        {error && (
          <p className="mt-3 text-sm text-red-600" role="alert">
            {error}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => openDialog("request")}
            className="rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-red-700 disabled:cursor-not-allowed disabled:bg-red-300"
            disabled={!canRequest || actionDisabled}
          >
            Schedule deletion
          </button>
          {canCancel && (
            <button
              type="button"
              onClick={() => openDialog("cancel")}
              className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-60"
              disabled={actionDisabled}
            >
              Cancel request
            </button>
          )}
        </div>
        {actionDisabled && (
          <p className="mt-3 text-sm text-amber-700">
            {holdActive
              ? `Deletion is blocked due to a legal hold${state?.holdReason ? `: ${state.holdReason}` : ""}.`
              : "Deletion cannot continue until billing issues are resolved."}
          </p>
        )}
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-1">
          <h3 className="text-base font-semibold text-slate-900">Download your data</h3>
          <p className="text-sm text-slate-600">
            Generate a JSON export of your account before it is deleted. Download links expire automatically after a
            short retention window.
          </p>
        </div>
        <div className="mt-3 flex flex-col gap-3">
          <label className="text-sm text-slate-600">
            Account password (if set)
            <input
              type="password"
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-sm"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="••••••••"
            />
          </label>
          <label className="text-sm text-slate-600">
            2FA code (if enabled)
            <input
              type="text"
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-sm"
              value={totp}
              onChange={(event) => setTotp(event.target.value)}
              placeholder="123456"
            />
          </label>
        </div>
        {exportError && (
          <p className="mt-2 text-sm text-red-600" role="alert">
            {exportError}
          </p>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handleExportRequest()}
            className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={exportLoading}
          >
            {exportLoading ? "Preparing..." : "Request export"}
          </button>
          {exportStatus?.status === "ready" && exportStatus.downloadToken && (
            <button
              type="button"
              onClick={() => void handleExportDownload()}
              className="rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800"
            >
              Download JSON export
            </button>
          )}
          {exportStatus?.expiresAt && (
            <p className="text-xs text-slate-500">
              Expires {formatDate(exportStatus.expiresAt)} • status {exportStatus.status}
            </p>
          )}
        </div>
      </div>

      {dialogMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl">
            <h3 className="text-lg font-semibold text-slate-900">
              {dialogMode === "request" ? "Confirm account deletion" : "Cancel pending deletion"}
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              Type <span className="font-semibold">DELETE</span> to confirm. This is a permanent action once processing begins.
            </p>
            {dialogMode === "request" && (
              <label className="mt-4 block text-sm text-slate-600">
                Optional reason
                <textarea
                  className="mt-1 w-full rounded-md border border-slate-300 p-2 text-sm"
                  rows={3}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Let us know why you are leaving"
                />
              </label>
            )}
            <label className="mt-4 block text-sm text-slate-600">
              Confirmation text
              <input
                type="text"
                className="mt-1 w-full rounded-md border border-slate-300 p-2 text-sm uppercase tracking-widest"
                value={confirmText}
                onChange={(event) => setConfirmText(event.target.value)}
                placeholder="DELETE"
              />
            </label>
            {actionError && (
              <p className="mt-3 text-sm text-red-600" role="alert">
                {actionError}
              </p>
            )}
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={closeDialog}
                className="rounded-md border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                disabled={submitting}
              >
                Never mind
              </button>
              <button
                type="button"
                onClick={() => void handleConfirm()}
                className="rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-red-700 disabled:cursor-not-allowed disabled:bg-red-300"
                disabled={disableConfirm || submitting}
              >
                {submitting ? "Processing..." : dialogMode === "request" ? "Schedule deletion" : "Cancel request"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function DeletionStatusBanner({ phase }: { phase: AccountDeletionPhase }) {
  let message = "";
  if (phase === "scheduled") {
    message = "Deletion scheduled. We will erase your data automatically after the grace period.";
  } else if (phase === "pending") {
    message = "We're waiting for the grace period to finish before deleting your account.";
  } else if (phase === "in_progress") {
    message = "Deletion is running now. This can take a few minutes.";
  } else if (phase === "blocked") {
    message = "We ran into an issue deleting your account. Please contact support so we can finish it.";
  } else if (phase === "complete") {
    message = "Your account has been permanently deleted.";
  } else if (phase === "cancelled") {
    message = "Deletion was cancelled and your account remains active.";
  }
  if (!message) return null;
  return (
    <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
      {message}
    </div>
  );
}

