import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { fetchDashboardSummary, type DashboardSummary } from "../../api/dashboard";
import {
  cancelAccountDeletion,
  downloadDataExport,
  fetchAccountDeletionState,
  fetchDataExportStatus,
  issueDeletionReauth,
  requestAccountDeletion,
  requestDataExport,
  type AccountDeletionState,
  type DataExportStatus,
} from "../../api/accountDeletion";
import { MemberJourneyCard } from "../../components/member/MemberJourneyCard";
import { HttpError } from "../../api/http";
import { buildDashboardMemberJourney } from "../../lib/memberJourney";

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

function formatDate(value?: string | null): string | null {
  if (!value) return null;
  try {
    return dateFormatter.format(new Date(value));
  } catch {
    return value;
  }
}

function isApiUnavailable(error: unknown): boolean {
  return error instanceof HttpError && (error.response.status === 404 || error.response.status === 405 || error.response.status === 501);
}

function toMessage(error: unknown, fallback: string): string {
  if (!(error instanceof HttpError)) {
    return fallback;
  }
  if (error.response.status === 401) {
    return "Confirm your password or 2FA code to continue.";
  }
  if (error.response.status === 403) {
    return "This action is not available for your account right now.";
  }
  if (error.response.status === 409) {
    return "This request is already in progress.";
  }
  if (error.response.status === 429) {
    return "Too many attempts. Please wait and try again.";
  }
  return fallback;
}

function deletionSummary(state: AccountDeletionState | null): string {
  const phase = state?.phase ?? "none";
  if (phase === "scheduled") return "Deletion requested and scheduled. Your account stays active until that date.";
  if (phase === "pending") return "Deletion request is pending and can still be cancelled.";
  if (phase === "in_progress") return "Deletion is currently in progress.";
  if (phase === "complete") return "Your account has been deleted.";
  if (phase === "blocked") return "We could not complete your deletion. Please contact support so we can finish it.";
  if (phase === "cancelled") return "Deletion request was cancelled.";
  return "No deletion request submitted.";
}

// Same destination as the Membership page's "Manage or cancel directly in PayPal" link.
function PaypalAutopayLink() {
  return (
    <a
      href="https://www.paypal.com/myaccount/autopay/"
      target="_blank"
      rel="noreferrer"
      className="font-semibold text-[var(--verami-color-primary)] hover:opacity-80"
    >
      paypal.com/myaccount/autopay
    </a>
  );
}

export function DashboardPrivacyPage() {
  const loadRequestRef = useRef(0);
  const [loading, setLoading] = useState(true);
  const [apiUnavailable, setApiUnavailable] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dashboardSummary, setDashboardSummary] = useState<DashboardSummary | null>(null);

  const [deletionState, setDeletionState] = useState<AccountDeletionState | null>(null);
  const [exportStatus, setExportStatus] = useState<DataExportStatus | null>(null);

  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [deletionReason, setDeletionReason] = useState("");
  const [deletionConfirm, setDeletionConfirm] = useState("");

  const [exportBusy, setExportBusy] = useState(false);
  const [deletionBusy, setDeletionBusy] = useState(false);
  const [downloadBusy, setDownloadBusy] = useState(false);

  const [exportError, setExportError] = useState<string | null>(null);
  const [deletionError, setDeletionError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const canRequestDeletion = useMemo(() => {
    const phase = deletionState?.phase ?? "none";
    return ["none", "cancelled", "complete", "blocked"].includes(phase);
  }, [deletionState?.phase]);

  const canCancelDeletion = useMemo(() => {
    const phase = deletionState?.phase ?? "none";
    return ["scheduled", "pending"].includes(phase);
  }, [deletionState?.phase]);

  const loadPrivacyState = useCallback(async () => {
    const requestId = loadRequestRef.current + 1;
    loadRequestRef.current = requestId;
    setLoading(true);
    setLoadError(null);
    const [deletionResult, exportResult, dashboardResult] = await Promise.allSettled([
      fetchAccountDeletionState(),
      fetchDataExportStatus(),
      fetchDashboardSummary(),
    ]);

    if (requestId !== loadRequestRef.current) {
      return;
    }

    if (dashboardResult.status === "fulfilled") {
      setDashboardSummary(dashboardResult.value);
    } else {
      console.error("dashboard summary fetch failed", dashboardResult.reason);
      setDashboardSummary(null);
    }

    if (deletionResult.status === "fulfilled" && exportResult.status === "fulfilled") {
      setDeletionState(deletionResult.value);
      setExportStatus(exportResult.value);
      setApiUnavailable(false);
      setLoading(false);
      return;
    }

    const error =
      deletionResult.status === "rejected"
        ? deletionResult.reason
        : exportResult.status === "rejected"
          ? exportResult.reason
          : new Error("privacy_state_unavailable");
    if (isApiUnavailable(error)) {
      setApiUnavailable(true);
      setDeletionState(null);
      setExportStatus(null);
    } else {
      setLoadError(toMessage(error, "We couldn’t load privacy status right now."));
    }
    setLoading(false);
  }, []);
  const memberJourney = useMemo(
    () => (dashboardSummary ? buildDashboardMemberJourney(dashboardSummary, "safety") : null),
    [dashboardSummary],
  );

  useEffect(() => {
    void loadPrivacyState();
  }, [loadPrivacyState]);

  const handleExportRequest = useCallback(async () => {
    loadRequestRef.current += 1;
    setExportBusy(true);
    setExportError(null);
    setStatusMessage(null);
    try {
      const proof = await issueDeletionReauth({
        password: password || undefined,
        totp: totp || undefined,
        intent: "export",
      });
      const next = await requestDataExport(proof);
      setExportStatus(next);
      setStatusMessage("Data export requested. Refresh this page if status does not update.");
    } catch (error) {
      if (isApiUnavailable(error)) {
        setApiUnavailable(true);
      } else {
        setExportError(toMessage(error, "Could not request data export."));
      }
    } finally {
      setExportBusy(false);
    }
  }, [password, totp]);

  const handleExportDownload = useCallback(async () => {
    if (!exportStatus?.downloadToken) {
      return;
    }
    setDownloadBusy(true);
    setExportError(null);
    try {
      const blob = await downloadDataExport(exportStatus.downloadToken);
      const href = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = href;
      anchor.download = "verami-account-export.json";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(href);
    } catch {
      setExportError("Could not download your export file.");
    } finally {
      setDownloadBusy(false);
    }
  }, [exportStatus?.downloadToken]);

  const handleDeletionRequest = useCallback(async () => {
    if (deletionConfirm.trim().toUpperCase() !== "DELETE") {
      setDeletionError("Type DELETE to confirm this request.");
      return;
    }
    setDeletionBusy(true);
    setDeletionError(null);
    setStatusMessage(null);
    try {
      const proof = await issueDeletionReauth({
        confirmText: "DELETE",
        password: password || undefined,
        totp: totp || undefined,
        intent: "deletion",
      });
      const next = await requestAccountDeletion({ reason: deletionReason.trim() || undefined }, proof);
      setDeletionState(next ?? (await fetchAccountDeletionState()));
      setDeletionConfirm("");
      setDeletionReason("");
      setStatusMessage("Deletion request submitted.");
      await loadPrivacyState();
    } catch (error) {
      if (isApiUnavailable(error)) {
        setApiUnavailable(true);
      } else {
        setDeletionError(toMessage(error, "Could not submit deletion request."));
      }
    } finally {
      setDeletionBusy(false);
    }
  }, [deletionConfirm, deletionReason, loadPrivacyState, password, totp]);

  const handleDeletionCancel = useCallback(async () => {
    setDeletionBusy(true);
    setDeletionError(null);
    setStatusMessage(null);
    try {
      const proof = await issueDeletionReauth({
        password: password || undefined,
        totp: totp || undefined,
        intent: "cancel_deletion",
      });
      const next = await cancelAccountDeletion(proof);
      setDeletionState(next ?? (await fetchAccountDeletionState()));
      setStatusMessage("Deletion request cancelled.");
      await loadPrivacyState();
    } catch (error) {
      if (isApiUnavailable(error)) {
        setApiUnavailable(true);
      } else {
        setDeletionError(toMessage(error, "Could not cancel deletion request."));
      }
    } finally {
      setDeletionBusy(false);
    }
  }, [loadPrivacyState, password, totp]);

  return (
    <section className="space-y-4">
      <header className="rounded-3xl border border-white/70 bg-gradient-to-br from-[rgba(79,70,229,0.1)] via-white to-[rgba(255,107,87,0.12)] p-6 shadow-[0_20px_50px_rgba(15,23,42,0.09)]">
        <Link
          to="/dashboard"
          className="text-xs font-semibold uppercase tracking-wide text-[var(--verami-color-primary)] hover:opacity-80"
        >
          Back to dashboard
        </Link>
        <h1 className="mt-2 text-2xl font-semibold text-slate-900">Privacy</h1>
        <p className="text-sm text-slate-600">Manage data export and account deletion requests from one place.</p>
      </header>

      {memberJourney ? <MemberJourneyCard model={memberJourney} compact /> : null}

      <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
        <h2 className="text-lg font-semibold text-slate-900">What happens here</h2>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
            <p className="text-sm font-semibold text-slate-900">Data export</p>
            <p className="mt-1 text-xs text-slate-600">Request a JSON copy of your account records for your own archives.</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
            <p className="text-sm font-semibold text-slate-900">Account deletion</p>
            <p className="mt-1 text-xs text-slate-600">Schedule deletion with a clear confirmation flow and time window.</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
            <p className="text-sm font-semibold text-slate-900">Urgent trust issue</p>
            <p className="mt-1 text-xs text-slate-600">
              If a member feels unsafe, use match reporting first, then email{" "}
              <a href="mailto:support@verami.app" className="font-semibold text-[var(--verami-color-primary)] hover:opacity-80">
                support@verami.app
              </a>
              .
            </p>
          </div>
        </div>
      </article>

      {loading ? (
        <article className="rounded-3xl border border-white/70 bg-white/90 p-5 text-sm text-slate-600 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
          Loading privacy controls...
        </article>
      ) : null}

      {loadError ? (
        <article className="rounded-3xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
          {loadError}
        </article>
      ) : null}

      {statusMessage ? (
        <article className="rounded-3xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-700 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
          {statusMessage}
        </article>
      ) : null}

      {apiUnavailable ? (
        <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
          <h2 className="text-lg font-semibold text-slate-900">Privacy request API is unavailable in this environment</h2>
          <p className="mt-2 text-sm text-slate-600">
            Data export and deletion requests can still be handled manually. Use the actions below and our team will
            process the request outside the product flow.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <a
              href="mailto:support@verami.app?subject=Data%20export%20request"
              className="rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95"
            >
              Request data export
            </a>
            <a
              href="mailto:support@verami.app?subject=Account%20deletion%20request"
              className="rounded-md border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:border-rose-400"
            >
              Request account deletion
            </a>
          </div>
        </article>
      ) : (
        <>
          <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
            <h2 className="text-lg font-semibold text-slate-900">Data export</h2>
            <p className="mt-1 text-sm text-slate-600">
              Generate a downloadable JSON export of your account data. You may be asked for password or 2FA.
            </p>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <label className="text-sm text-slate-600">
                Password (if set)
                <input
                  type="password"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Optional"
                />
              </label>
              <label className="text-sm text-slate-600">
                2FA code (if enabled)
                <input
                  type="text"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  value={totp}
                  onChange={(event) => setTotp(event.target.value)}
                  placeholder="Optional"
                />
              </label>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleExportRequest()}
                disabled={exportBusy}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-slate-400 disabled:opacity-60"
              >
                {exportBusy ? "Requesting..." : "Request export"}
              </button>
              {exportStatus?.status === "ready" && exportStatus.downloadToken ? (
                <button
                  type="button"
                  onClick={() => void handleExportDownload()}
                  disabled={downloadBusy}
                  className="rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60"
                >
                  {downloadBusy ? "Preparing download..." : "Download JSON export"}
                </button>
              ) : null}
              <span className="text-xs text-slate-500">
                Status: {exportStatus?.status ?? "none"}
                {exportStatus?.expiresAt ? ` • Expires ${formatDate(exportStatus.expiresAt)}` : ""}
              </span>
            </div>
            {exportError ? <p className="mt-2 text-sm text-rose-600">{exportError}</p> : null}
          </article>

          <article className="rounded-3xl border border-rose-200 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
            <h2 className="text-lg font-semibold text-rose-700">Account deletion</h2>
            <p className="mt-1 text-sm text-slate-600">{deletionSummary(deletionState)}</p>
            {deletionState?.postponement?.reason === "open_stake" ? (
              <p className="mt-1 text-sm text-slate-600">
                Your deletion is waiting for an open Date Stake to be settled. It will finish automatically once it is.
              </p>
            ) : null}
            {deletionState?.postponement?.reason === "subscription_cancel_failed" ? (
              <p className="mt-1 text-sm text-slate-600">
                We could not cancel your PayPal subscription yet, so your deletion is waiting. We will try again
                automatically. You can also cancel it yourself in PayPal. <PaypalAutopayLink />
              </p>
            ) : null}
            <p className="mt-1 text-xs text-slate-500">
              We schedule deletion for the later of 30 days or your paid access end date. Active subscriptions are not refunded.
            </p>
            {deletionState?.subscriptionNotice === "paypal" ? (
              <p className="mt-1 text-xs text-slate-500">
                Your PayPal subscription stays active until your account is deleted, and we cancel it then. To avoid
                another charge before that, cancel it now in PayPal. <PaypalAutopayLink />
              </p>
            ) : null}
            {deletionState?.executableAt && !deletionState.postponement ? (
              <p className="mt-1 text-xs text-slate-500">Access continues until: {formatDate(deletionState.executableAt)}</p>
            ) : null}
            <label className="mt-3 block text-sm text-slate-600">
              Reason (optional)
              <textarea
                rows={3}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                value={deletionReason}
                onChange={(event) => setDeletionReason(event.target.value)}
                placeholder="Tell us why you’re leaving"
              />
            </label>
            <label className="mt-3 block text-sm text-slate-600">
              Type DELETE to confirm
              <input
                type="text"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm uppercase tracking-wide"
                value={deletionConfirm}
                onChange={(event) => setDeletionConfirm(event.target.value)}
                placeholder="DELETE"
              />
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleDeletionRequest()}
                disabled={!canRequestDeletion || deletionBusy}
                className="rounded-md bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {deletionBusy ? "Submitting..." : "Request deletion"}
              </button>
              <button
                type="button"
                onClick={() => void handleDeletionCancel()}
                disabled={!canCancelDeletion || deletionBusy}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-slate-400 disabled:opacity-60"
              >
                Cancel request
              </button>
            </div>
            {deletionError ? <p className="mt-2 text-sm text-rose-600">{deletionError}</p> : null}
          </article>
        </>
      )}
    </section>
  );
}
