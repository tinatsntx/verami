import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import type { AdminAccountPayload } from "../../api/admin";
import {
  adminCancelDeletion,
  adminForceDelete,
  adminRemoveLegalHold,
  adminSearchAccount,
  adminSetLegalHold,
  adminUpdateBilling
} from "../../api/admin";
import type { AccountDeletionPhase } from "../../api/accountDeletion";
import { HttpError } from "../../api/http";

const adminDateFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short"
});

function formatDateReadable(value?: string | Date) {
  if (!value) return "";
  try {
    const date = typeof value === "string" ? new Date(value) : value;
    return adminDateFormatter.format(date);
  } catch {
    return String(value);
  }
}

export function AdminDeletionConsole() {
  const [tokenInput, setTokenInput] = useState(() => sessionStorage.getItem("adminToken") ?? "");
  const [token, setToken] = useState(() => sessionStorage.getItem("adminToken") ?? "");
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<AdminAccountPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [holdReason, setHoldReason] = useState("");
  const [billingStatus, setBillingStatus] = useState("");

  useEffect(() => {
    if (result?.user.billingStatus) {
      setBillingStatus(result.user.billingStatus);
    }
    if (result?.user.deletionHoldReason) {
      setHoldReason(result.user.deletionHoldReason);
    }
  }, [result]);

  const saveToken = useCallback(
    (event: FormEvent) => {
      event.preventDefault();
      const trimmed = tokenInput.trim();
      setToken(trimmed);
      if (trimmed) {
        sessionStorage.setItem("adminToken", trimmed);
      } else {
        sessionStorage.removeItem("adminToken");
      }
    },
    [tokenInput]
  );

  const loadAccount = useCallback(async () => {
    if (!token || !query.trim()) return;
    setLoading(true);
    setError(null);
    setStatus(null);
    try {
      const payload = await adminSearchAccount(token, query.trim());
      setResult(payload);
    } catch (err) {
      if (err instanceof HttpError) {
        setError(`Lookup failed (HTTP ${err.response.status}).`);
      } else {
        setError("Lookup failed.");
      }
      setResult(null);
    } finally {
      setLoading(false);
    }
  }, [token, query]);

  const handleForce = useCallback(async () => {
    if (!token || !result) return;
    setStatus("Forcing deletion...");
    try {
      await adminForceDelete(token, result.user.id, "admin_force");
      await loadAccount();
      setStatus("Force delete enqueued.");
    } catch (err) {
      if (err instanceof HttpError) {
        setStatus(`Force delete failed (${await err.response.text()})`);
      } else {
        setStatus("Force delete failed.");
      }
    }
  }, [token, result, loadAccount]);

  const handleCancel = useCallback(async () => {
    if (!token || !result) return;
    setStatus("Cancelling deletion...");
    try {
      await adminCancelDeletion(token, result.user.id);
      await loadAccount();
      setStatus("Cancellation complete.");
    } catch (err) {
      setStatus("Cancel failed.");
    }
  }, [token, result, loadAccount]);

  const applyHold = useCallback(
    async (active: boolean) => {
      if (!token || !result) return;
      if (active && !holdReason.trim()) {
        setStatus("Provide a reason for the legal hold.");
        return;
      }
      setStatus(active ? "Applying legal hold..." : "Removing legal hold...");
      try {
        if (active) {
          await adminSetLegalHold(token, result.user.id, holdReason.trim());
        } else {
          await adminRemoveLegalHold(token, result.user.id);
          setHoldReason("");
        }
        await loadAccount();
        setStatus(active ? "Legal hold applied." : "Legal hold removed.");
      } catch {
        setStatus("Legal hold update failed.");
      }
    },
    [token, result, holdReason, loadAccount]
  );

  const applyBilling = useCallback(async () => {
    if (!token || !result || !billingStatus.trim()) return;
    setStatus("Updating billing status...");
    try {
      await adminUpdateBilling(token, result.user.id, billingStatus.trim());
      await loadAccount();
      setStatus("Billing status updated.");
    } catch {
      setStatus("Billing update failed.");
    }
  }, [token, result, billingStatus, loadAccount]);

  const auditRows = useMemo(() => result?.audit ?? [], [result]);

  if (!token) {
    return (
      <div className="mx-auto mt-10 max-w-md space-y-4 rounded-lg border border-slate-200 bg-white p-6 shadow">
        <h1 className="text-xl font-semibold text-slate-900">Admin console access</h1>
        <p className="text-sm text-slate-600">
          Enter the admin API token issued via infrastructure. Traffic should be restricted via VPN/IP allowlists.
        </p>
        <form className="space-y-3" onSubmit={saveToken}>
          <input
            type="password"
            value={tokenInput}
            onChange={(event) => setTokenInput(event.target.value)}
            className="w-full rounded-md border border-slate-300 p-2 text-sm"
            placeholder="Admin token"
          />
          <button
            type="submit"
            className="w-full rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow hover:bg-slate-800"
          >
            Continue
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6 p-6">
      <form
        className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-5 shadow"
        onSubmit={(event) => {
          event.preventDefault();
          void loadAccount();
        }}
      >
        <div className="flex items-center gap-3">
          <input
            type="text"
            className="flex-1 rounded-md border border-slate-300 p-2 text-sm"
            placeholder="Search by email or account ID"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <button
            type="submit"
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow disabled:opacity-60"
            disabled={loading || !query.trim()}
          >
            {loading ? "Searching..." : "Search"}
          </button>
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        {status && !error && <p className="text-sm text-slate-600">{status}</p>}
      </form>

      {result && (
        <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 shadow">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{result.user.displayName || result.user.email}</h2>
            <p className="text-sm text-slate-600">{result.user.email}</p>
          </div>
          <dl className="grid grid-cols-2 gap-3 text-sm text-slate-700">
            <div>
              <dt className="text-slate-500">Account ID</dt>
              <dd className="font-mono text-slate-900">{result.user.id}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Status</dt>
              <dd>{result.user.accountStatus}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Billing</dt>
              <dd>{result.user.billingStatus}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Hold</dt>
              <dd>{result.user.deletionHold ? result.user.deletionHoldReason || "Active legal hold" : "None"}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Deletion phase</dt>
              <dd>{phaseLabel(result.deletionState.phase)}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Force request?</dt>
              <dd>{result.deletionState.force ? "Yes" : "No"}</dd>
            </div>
          </dl>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void handleForce()}
              className="rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white shadow disabled:opacity-50"
              disabled={result.deletionState.phase === "in_progress"}
            >
              Force delete
            </button>
            <button
              type="button"
              onClick={() => void handleCancel()}
              className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel pending deletion
            </button>
          </div>

          <div className="rounded-md border border-slate-200 p-3">
            <h3 className="text-sm font-semibold text-slate-900">Legal hold</h3>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                className="flex-1 rounded-md border border-slate-300 p-2 text-sm"
                placeholder="Reason (required to add hold)"
                value={holdReason}
                onChange={(event) => setHoldReason(event.target.value)}
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
                  onClick={() => void applyHold(true)}
                >
                  Apply hold
                </button>
                <button
                  type="button"
                  className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
                  onClick={() => void applyHold(false)}
                >
                  Remove
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-md border border-slate-200 p-3">
            <h3 className="text-sm font-semibold text-slate-900">Billing status</h3>
            <div className="mt-2 flex gap-2">
              <input
                type="text"
                className="flex-1 rounded-md border border-slate-300 p-2 text-sm"
                value={billingStatus}
                onChange={(event) => setBillingStatus(event.target.value)}
                placeholder="e.g., paid / unpaid / dispute"
              />
              <button
                type="button"
                className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
                onClick={() => void applyBilling()}
              >
                Update
              </button>
            </div>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-slate-900">Audit log</h3>
            <div className="mt-2 max-h-64 overflow-y-auto rounded border border-slate-200 text-xs text-slate-600">
              <table className="min-w-full divide-y divide-slate-100">
                <thead>
                  <tr className="bg-slate-50">
                    <th className="px-3 py-2 text-left font-medium text-slate-500">Time</th>
                    <th className="px-3 py-2 text-left font-medium text-slate-500">Event</th>
                    <th className="px-3 py-2 text-left font-medium text-slate-500">Payload</th>
                  </tr>
                </thead>
                <tbody>
                  {auditRows.map((row) => (
                    <tr key={row.id} className="odd:bg-white even:bg-slate-50">
                      <td className="px-3 py-2">{formatDateReadable(row.createdAt)}</td>
                      <td className="px-3 py-2 font-mono">{row.event}</td>
                      <td className="px-3 py-2">{JSON.stringify(row.payload)}</td>
                    </tr>
                  ))}
                  {!auditRows.length && (
                    <tr>
                      <td colSpan={3} className="px-3 py-2 text-center text-slate-400">
                        No audit entries yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function phaseLabel(phase: AccountDeletionPhase) {
  switch (phase) {
    case "scheduled":
      return "Scheduled";
    case "pending":
      return "Pending";
    case "in_progress":
      return "In progress";
    case "complete":
      return "Complete";
    case "blocked":
      return "Blocked";
    case "cancelled":
      return "Cancelled";
    default:
      return "None";
  }
}
