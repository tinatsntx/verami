import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { API, HttpError, getJSON, postJSON } from "../../api/http";
import { ensureBackendToken } from "../../lib/authClient";

type Verification = {
  id: string;
  userId: string | null;
  status: string;
  reason?: string | null;
  submittedAt: string;
  lastActionBy?: string | null;
  notes?: string | null;
};

type Dispute = {
  id: string;
  userId: string | null;
  counterpartyId: string | null;
  type?: string | null;
  severity?: number | null;
  state: string;
  slaDue?: string | null;
  resolutionSummary?: string | null;
};

type AiFlag = {
  id: string;
  objectType?: string | null;
  objectId?: string | null;
  riskScore?: number | null;
  label?: string | null;
  explanation?: string | null;
  requiresHuman: boolean;
  status?: string | null;
  createdAt: string;
};

type PendingSelfie = {
  id: string;
  email: string | null;
  selfieUploadedAt: string | null;
  selfieStatus: string;
  selfieReviewReason: string | null;
  selfieLastCheckedAt: string | null;
};

type LoadState = "idle" | "loading" | "error";
type DeleteState = "idle" | "working" | "done" | "error";

type AdminBase = "/api/admin" | "/admin";

const ADMIN_BASES: AdminBase[] = ["/api/admin", "/admin"];

async function requestAdmin<T>(
  path: string,
  options: { method?: "GET" | "POST"; body?: unknown } = {},
  preferredBase?: AdminBase | null,
): Promise<{ data: T; base: AdminBase }> {
  const bases = preferredBase ? [preferredBase] : ADMIN_BASES;
  let lastError: unknown;

  for (const base of bases) {
    try {
      if (options.method === "POST") {
        const data = await postJSON<T>(`${base}${path}`, options.body ?? {});
        return { data, base };
      }
      const data = await getJSON<T>(`${base}${path}`);
      return { data, base };
    } catch (error) {
      if (error instanceof HttpError) {
        if (error.response.status === 404 && !preferredBase) {
          lastError = error;
          continue;
        }
        if ((error.response.status === 401 || error.response.status === 403) && !preferredBase) {
          throw Object.assign(error, { adminBase: base });
        }
      }
      lastError = error;
      if (preferredBase) {
        break;
      }
    }
  }

  throw lastError ?? new Error("Admin API not available");
}

const Card: React.FC<{ title: string; children: React.ReactNode; description?: string }> = ({
  title,
  description,
  children,
}) => (
  <div className="admin-card">
    <div className="admin-card__header">
      <h3>{title}</h3>
      {description ? <p className="admin-card__desc">{description}</p> : null}
    </div>
    {children}
  </div>
);

export const AdminConsole: React.FC = () => {
  const [tab, setTab] = useState<"verifications" | "disputes" | "flags" | "selfies">("verifications");
  const [adminBase, setAdminBase] = useState<AdminBase | null>(null);

  const [verifications, setVerifications] = useState<Verification[]>([]);
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [flags, setFlags] = useState<AiFlag[]>([]);
  const [selfies, setSelfies] = useState<PendingSelfie[]>([]);
  const [selfieScope, setSelfieScope] = useState<"pending" | "reviewed">("pending");
  const [selfiePreviews, setSelfiePreviews] = useState<Record<string, string>>({});
  const [selfiePreviewErrors, setSelfiePreviewErrors] = useState<Record<string, string>>({});
  const selfiePreviewRef = useRef<Record<string, string>>({});
  const [deleteEmail, setDeleteEmail] = useState("");
  const [deleteState, setDeleteState] = useState<DeleteState>("idle");
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [state, setState] = useState<LoadState>("idle");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setState("loading");
    setError(null);
    try {
      const baseResponse = await requestAdmin<{ items: PendingSelfie[] }>("/selfies/pending", {}, adminBase);
      const activeBase = adminBase ?? baseResponse.base;
      if (!adminBase) {
        setAdminBase(baseResponse.base);
      }

      let selfieResponse = baseResponse;
      if (selfieScope === "reviewed") {
        try {
          selfieResponse = await requestAdmin<{ items: PendingSelfie[] }>(
            "/selfies/recent",
            {},
            activeBase,
          );
        } catch (error) {
          if (error instanceof HttpError && error.response.status === 404) {
            selfieResponse = { data: { items: [] }, base: activeBase as AdminBase };
          } else {
            throw error;
          }
        }
      }

      setSelfies(selfieResponse.data.items);

      const resolveOptional = async <T,>(path: string, fallback: T) => {
        try {
          const response = await requestAdmin<T>(path, {}, activeBase);
          return response.data;
        } catch (error) {
          if (error instanceof HttpError && error.response.status === 404) {
            return fallback;
          }
          throw error;
        }
      };

      const [v, d, f] = await Promise.all([
        resolveOptional<{ items: Verification[] }>("/verifications", { items: [] }),
        resolveOptional<{ items: Dispute[] }>("/disputes", { items: [] }),
        resolveOptional<{ items: AiFlag[] }>("/ai-flags", { items: [] }),
      ]);

      setVerifications(v.items);
      setDisputes(d.items);
      setFlags(f.items);
      setState("idle");
    } catch (err) {
      console.error(err);
      if (!adminBase && err && typeof err === "object" && "adminBase" in err) {
        const base = (err as { adminBase?: AdminBase }).adminBase;
        if (base) {
          setAdminBase(base);
        }
      }
      if (err instanceof HttpError) {
        if (err.response.status === 401) {
          setError("Admin access required. Sign in with an admin account.");
        } else if (err.response.status === 403) {
          setError("Admin permissions required for this account.");
        } else if (err.response.status === 404) {
          setError("Admin API not available for this environment.");
        } else {
          setError(`Admin request failed (${err.response.status}).`);
        }
      } else {
        setError((err as Error).message);
      }
      setState("error");
    }
  }, [adminBase, selfieScope]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const activeIds = new Set(selfies.map((item) => item.id));
    setSelfiePreviews((prev) => {
      let changed = false;
      const next: Record<string, string> = {};
      for (const [id, url] of Object.entries(prev)) {
        if (activeIds.has(id)) {
          next[id] = url;
        } else {
          URL.revokeObjectURL(url);
          changed = true;
        }
      }
      if (changed) {
        selfiePreviewRef.current = next;
        return next;
      }
      return prev;
    });
    setSelfiePreviewErrors((prev) => {
      let changed = false;
      const next: Record<string, string> = {};
      for (const [id, message] of Object.entries(prev)) {
        if (activeIds.has(id)) {
          next[id] = message;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [selfies]);

  useEffect(() => {
    if (!adminBase || !selfies.length) {
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    const loadPreviews = async () => {
      const token = await ensureBackendToken();
      if (!token || cancelled) {
        return;
      }

      const missing = selfies.filter((item) => !selfiePreviews[item.id]);
      if (!missing.length) {
        return;
      }

      await Promise.all(
        missing.map(async (item) => {
          try {
            const response = await fetch(`${API}${adminBase}/selfies/${item.id}`, {
              method: "GET",
              headers: {
                Authorization: `Bearer ${token}`,
              },
              credentials: "include",
              signal: controller.signal,
            });

            if (!response.ok) {
              throw new Error(`Selfie preview unavailable (${response.status}).`);
            }

            const blob = await response.blob();
            if (cancelled) {
              return;
            }

            const url = URL.createObjectURL(blob);
            setSelfiePreviews((prev) => {
              if (prev[item.id]) {
                URL.revokeObjectURL(url);
                return prev;
              }
              const next = { ...prev, [item.id]: url };
              selfiePreviewRef.current = next;
              return next;
            });
          } catch (error) {
            if (cancelled) {
              return;
            }
            setSelfiePreviewErrors((prev) => {
              if (prev[item.id]) {
                return prev;
              }
              return { ...prev, [item.id]: "Preview unavailable" };
            });
          }
        }),
      );
    };

    void loadPreviews();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [adminBase, selfies, selfiePreviews]);

  useEffect(() => {
    return () => {
      Object.values(selfiePreviewRef.current).forEach((url) => {
        URL.revokeObjectURL(url);
      });
    };
  }, []);

  const approve = useCallback(async (id: string) => {
    const response = await requestAdmin(`/verifications/${id}/approve`, { method: "POST" }, adminBase);
    if (!adminBase) {
      setAdminBase(response.base);
    }
    await load();
  }, [adminBase, load]);

  const deny = useCallback(async (id: string) => {
    const response = await requestAdmin(`/verifications/${id}/deny`, { method: "POST" }, adminBase);
    if (!adminBase) {
      setAdminBase(response.base);
    }
    await load();
  }, [adminBase, load]);

  const updateDisputeState = useCallback(
    async (id: string, state: string) => {
      const response = await requestAdmin(
        `/disputes/${id}/update`,
        { method: "POST", body: { state } },
        adminBase,
      );
      if (!adminBase) {
        setAdminBase(response.base);
      }
      await load();
    },
    [adminBase, load],
  );

  const dismissFlag = useCallback(async (id: string) => {
    const response = await requestAdmin(`/ai-flags/${id}/dismiss`, { method: "POST" }, adminBase);
    if (!adminBase) {
      setAdminBase(response.base);
    }
    await load();
  }, [adminBase, load]);

  const escalateFlag = useCallback(async (id: string) => {
    const response = await requestAdmin(`/ai-flags/${id}/escalate`, { method: "POST" }, adminBase);
    if (!adminBase) {
      setAdminBase(response.base);
    }
    await load();
  }, [adminBase, load]);

  const approveSelfie = useCallback(async (userId: string) => {
    const response = await requestAdmin(`/selfies/${userId}/approve`, { method: "POST" }, adminBase);
    if (!adminBase) {
      setAdminBase(response.base);
    }
    await load();
  }, [adminBase, load]);

  const rejectSelfie = useCallback(async (userId: string) => {
    const response = await requestAdmin(`/selfies/${userId}/reject`, { method: "POST" }, adminBase);
    if (!adminBase) {
      setAdminBase(response.base);
    }
    await load();
  }, [adminBase, load]);

  const deleteUser = useCallback(
    async (userId: string, email: string | null) => {
      const label = email ?? userId;
      const confirmed = window.confirm(
        `Delete user ${label}? This permanently removes their account and intake data.`,
      );
      if (!confirmed) {
        return;
      }
      const response = await requestAdmin(`/users/${userId}/delete`, { method: "POST" }, adminBase);
      if (!adminBase) {
        setAdminBase(response.base);
      }
      await load();
    },
    [adminBase, load],
  );

  const deleteByEmail = useCallback(async () => {
    const normalizedEmail = deleteEmail.trim().toLowerCase();
    if (!normalizedEmail) {
      setDeleteError("Enter an email to delete.");
      setDeleteState("error");
      return;
    }
    const confirmed = window.confirm(
      `Delete user ${normalizedEmail}? This permanently removes their account and intake data.`,
    );
    if (!confirmed) {
      return;
    }
    setDeleteState("working");
    setDeleteError(null);
    try {
      const response = await requestAdmin(
        "/users/delete-by-email",
        { method: "POST", body: { email: normalizedEmail } },
        adminBase,
      );
      if (!adminBase) {
        setAdminBase(response.base);
      }
      setDeleteState("done");
      setDeleteEmail("");
      await load();
    } catch (err) {
      if (err instanceof HttpError) {
        setDeleteError(`Delete failed (${err.response.status}).`);
      } else {
        setDeleteError((err as Error).message);
      }
      setDeleteState("error");
    }
  }, [adminBase, deleteEmail, load]);

  const renderVerifications = useMemo(
    () => (
      <Card title="Verifications" description="Review and decision pending verifications.">
        <div className="admin-table">
          <div className="admin-table__head">
            <span>User</span>
            <span>Status</span>
            <span>Reason</span>
            <span>Submitted</span>
            <span>Actions</span>
          </div>
          {verifications.map((v) => (
            <div className="admin-table__row" key={v.id}>
              <span>{v.userId ?? ""}</span>
              <span className={`badge badge-${v.status}`}>{v.status}</span>
              <span>{v.reason ?? ""}</span>
              <span>{new Date(v.submittedAt).toLocaleString()}</span>
              <span className="admin-actions">
                <button onClick={() => void approve(v.id)}>Approve</button>
                <button onClick={() => void deny(v.id)} className="danger">
                  Deny
                </button>
              </span>
            </div>
          ))}
          {!verifications.length && <div className="admin-table__empty">No verifications found.</div>}
        </div>
      </Card>
    ),
    [approve, deny, verifications],
  );

  const renderDisputes = useMemo(
    () => (
      <Card title="Disputes" description="Track and resolve open disputes.">
        <div className="admin-table">
          <div className="admin-table__head">
            <span>ID</span>
            <span>User</span>
            <span>Counterparty</span>
            <span>State</span>
            <span>Actions</span>
          </div>
          {disputes.map((d) => (
            <div className="admin-table__row" key={d.id}>
              <span>{d.id.slice(0, 8)}</span>
              <span>{d.userId ?? ""}</span>
              <span>{d.counterpartyId ?? ""}</span>
              <span className={`badge badge-${d.state}`}>{d.state}</span>
              <span className="admin-actions">
                <button onClick={() => void updateDisputeState(d.id, "needs_info")}>Needs info</button>
                <button onClick={() => void updateDisputeState(d.id, "resolved")} className="success">
                  Resolve
                </button>
              </span>
            </div>
          ))}
          {!disputes.length && <div className="admin-table__empty">No disputes found.</div>}
        </div>
      </Card>
    ),
    [disputes, updateDisputeState],
  );

  const renderFlags = useMemo(
    () => (
      <Card title="AI Flags" description="AI-flagged items that may need human review.">
        <div className="admin-table">
          <div className="admin-table__head">
            <span>ID</span>
            <span>Type</span>
            <span>Label</span>
            <span>Risk</span>
            <span>Status</span>
            <span>Actions</span>
          </div>
          {flags.map((f) => (
            <div className="admin-table__row" key={f.id}>
              <span>{f.id.slice(0, 8)}</span>
              <span>{f.objectType ?? ""}</span>
              <span>{f.label ?? ""}</span>
              <span>{f.riskScore ?? ""}</span>
              <span className={`badge badge-${f.status ?? "open"}`}>{f.status ?? "open"}</span>
              <span className="admin-actions">
                <button onClick={() => void dismissFlag(f.id)}>Dismiss</button>
                <button onClick={() => void escalateFlag(f.id)} className="danger">
                  Escalate
                </button>
              </span>
            </div>
          ))}
          {!flags.length && <div className="admin-table__empty">No flags found.</div>}
        </div>
      </Card>
    ),
    [dismissFlag, escalateFlag, flags],
  );

  const renderSelfies = useMemo(
    () => (
      <Card title="Selfies" description="Review pending selfies and override decisions.">
        <div className="admin-selfie-filters">
          <button
            className={selfieScope === "pending" ? "active" : ""}
            onClick={() => setSelfieScope("pending")}
          >
            Pending
          </button>
          <button
            className={selfieScope === "reviewed" ? "active" : ""}
            onClick={() => setSelfieScope("reviewed")}
          >
            Reviewed
          </button>
        </div>
        <div className="admin-table admin-table--selfies">
          <div className="admin-table__head admin-table__head--selfie">
            <span>User</span>
            <span>Uploaded</span>
            <span>Preview</span>
            <span>Actions</span>
          </div>
          {selfies.map((u) => (
            <div className="admin-table__row admin-table__row--selfie" key={u.id}>
              <span className="admin-selfie-meta">
                <strong>{u.email ?? "(no email)"}</strong>
                <span className="muted">{u.id}</span>
                <span className={`badge badge-${u.selfieStatus}`}>{u.selfieStatus.replace(/_/g, " ")}</span>
                {u.selfieReviewReason ? <span className="muted">Reason: {u.selfieReviewReason}</span> : null}
                {u.selfieLastCheckedAt ? (
                  <span className="muted">Last checked: {new Date(u.selfieLastCheckedAt).toLocaleString()}</span>
                ) : null}
              </span>
              <span>{u.selfieUploadedAt ? new Date(u.selfieUploadedAt).toLocaleString() : "N/A"}</span>
              <span>
                {selfiePreviews[u.id] ? (
                  <img
                    src={selfiePreviews[u.id]}
                    alt="User selfie"
                    className="admin-selfie-img"
                    loading="lazy"
                  />
                ) : (
                  <div className="admin-selfie-placeholder">
                    {selfiePreviewErrors[u.id] ?? "Loading preview..."}
                  </div>
                )}
              </span>
              <span className="admin-actions">
                <button className="success" onClick={() => void approveSelfie(u.id)}>
                  Approve
                </button>
                <button className="danger" onClick={() => void rejectSelfie(u.id)}>
                  Reject
                </button>
                <button className="danger" onClick={() => void deleteUser(u.id, u.email)}>
                  Delete user
                </button>
              </span>
            </div>
          ))}
          {!selfies.length && <div className="admin-table__empty">No selfies found.</div>}
        </div>
      </Card>
    ),
    [approveSelfie, deleteUser, rejectSelfie, selfiePreviewErrors, selfiePreviews, selfies, selfieScope],
  );

  const renderDangerZone = useMemo(
    () => (
      <Card title="Danger Zone" description="Delete a user account to start over.">
        <div className="admin-danger">
          <label className="admin-danger__label">Email</label>
          <div className="admin-danger__row">
            <input
              type="email"
              value={deleteEmail}
              placeholder="name@example.com"
              onChange={(event) => setDeleteEmail(event.target.value)}
            />
            <button
              className="danger"
              onClick={() => void deleteByEmail()}
              disabled={deleteState === "working"}
            >
              {deleteState === "working" ? "Deleting..." : "Delete user"}
            </button>
          </div>
          <p className="admin-danger__hint">
            Admin access is granted by email allowlist, so deleting this account will remove data but
            you can sign back in to recreate it.
          </p>
          {deleteError ? <div className="admin-danger__error">{deleteError}</div> : null}
          {deleteState === "done" ? <div className="admin-danger__success">User deleted.</div> : null}
        </div>
      </Card>
    ),
    [deleteByEmail, deleteEmail, deleteError, deleteState],
  );

  const styles = `
    .admin-shell { padding: 2rem; display: grid; gap: 1.5rem; }
    .admin-shell__header { display: grid; gap: 0.6rem; }
    .admin-shell__subtitle { color: #4b5563; margin: 0; }
    .admin-tabs { display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center; }
    .admin-tabs button { border: 1px solid #e5e7eb; background: #fff; padding: 0.45rem 0.85rem; border-radius: 999px; cursor: pointer; }
    .admin-tabs button.active { background: #111827; color: #fff; border-color: #111827; }
    .admin-tabs button:disabled { opacity: 0.6; cursor: not-allowed; }
    .admin-selfie-filters { display: flex; gap: 0.5rem; margin-bottom: 0.75rem; }
    .admin-selfie-filters button { border: 1px solid #e5e7eb; background: #fff; padding: 0.35rem 0.75rem; border-radius: 999px; cursor: pointer; font-size: 0.85rem; }
    .admin-selfie-filters button.active { background: #111827; color: #fff; border-color: #111827; }
    .admin-error { padding: 0.75rem 1rem; border-radius: 12px; border: 1px solid #fca5a5; background: #fef2f2; color: #b91c1c; }
    .admin-grid { display: grid; gap: 1.25rem; }
    .admin-card { border: 1px solid #e5e7eb; border-radius: 12px; padding: 1rem; background: #fff; }
    .admin-card__header h3 { margin: 0 0 0.25rem 0; }
    .admin-card__desc { margin: 0; color: #6b7280; }
    .admin-danger { display: grid; gap: 0.75rem; }
    .admin-danger__row { display: flex; gap: 0.5rem; flex-wrap: wrap; }
    .admin-danger__row input { flex: 1; min-width: 220px; border: 1px solid #e5e7eb; border-radius: 8px; padding: 0.4rem 0.6rem; }
    .admin-danger__label { font-weight: 600; color: #111827; }
    .admin-danger__hint { color: #6b7280; margin: 0; font-size: 0.9rem; }
    .admin-danger__error { padding: 0.5rem 0.75rem; border-radius: 10px; border: 1px solid #fecdd3; background: #fff1f2; color: #b91c1c; }
    .admin-danger__success { padding: 0.5rem 0.75rem; border-radius: 10px; border: 1px solid #bbf7d0; background: #f0fdf4; color: #15803d; }
    .admin-table { width: 100%; display: grid; gap: 0.35rem; }
    .admin-table__head, .admin-table__row { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 0.5rem; align-items: center; }
    .admin-table__head { font-weight: 600; color: #4b5563; border-bottom: 1px solid #e5e7eb; padding-bottom: 0.35rem; }
    .admin-table__row { padding: 0.3rem 0; border-bottom: 1px solid #f3f4f6; }
    .admin-table--selfies .admin-table__head, .admin-table--selfies .admin-table__row { grid-template-columns: 2fr 1fr 2fr 1fr; }
    .admin-selfie-img { max-width: 140px; max-height: 140px; border-radius: 8px; object-fit: cover; box-shadow: 0 1px 4px rgba(0,0,0,0.1); }
    .admin-selfie-placeholder { width: 140px; height: 140px; border-radius: 8px; border: 1px dashed #cbd5f5; color: #6b7280; display: grid; place-items: center; font-size: 0.8rem; text-align: center; padding: 0.5rem; }
    .admin-selfie-meta { display: grid; gap: 0.15rem; }
    .muted { color: #6b7280; font-size: 0.85rem; }
    .admin-actions { display: flex; gap: 0.35rem; flex-wrap: wrap; }
    .admin-actions button { border: 1px solid #e5e7eb; background: #f9fafb; padding: 0.25rem 0.6rem; border-radius: 8px; cursor: pointer; }
    .admin-actions button.danger { border-color: #fecdd3; background: #fff1f2; color: #b91c1c; }
    .admin-actions button.success { border-color: #bbf7d0; background: #f0fdf4; color: #15803d; }
    .admin-table__empty { color: #6b7280; padding: 0.5rem 0; }
    .badge { padding: 0.15rem 0.45rem; border-radius: 999px; font-size: 0.8rem; text-transform: capitalize; background: #f3f4f6; color: #111827; display: inline-block; width: fit-content; }
    .badge-approved, .badge-resolved { background: #ecfdf3; color: #166534; }
    .badge-denied, .badge-dismissed { background: #fef2f2; color: #b91c1c; }
    .badge-needs_info, .badge-escalated { background: #eef2ff; color: #3730a3; }
    .badge-needs_manual_review { background: #fffbeb; color: #92400e; }
  `;

  return (
    <div className="admin-shell">
      <style>{styles}</style>
      <header className="admin-shell__header">
        <h1>Admin Console</h1>
        <p className="admin-shell__subtitle">Lightweight controls for verifications, disputes, AI flags, and selfies.</p>
        <div className="admin-tabs">
          <button className={tab === "verifications" ? "active" : ""} onClick={() => setTab("verifications")}>
            Verifications
          </button>
          <button className={tab === "disputes" ? "active" : ""} onClick={() => setTab("disputes")}>
            Disputes
          </button>
          <button className={tab === "flags" ? "active" : ""} onClick={() => setTab("flags")}>
            AI Flags
          </button>
          <button className={tab === "selfies" ? "active" : ""} onClick={() => setTab("selfies")}>
            Selfies
          </button>
          <button onClick={() => void load()} disabled={state === "loading"}>
            Refresh
          </button>
        </div>
        {error ? <div className="admin-error">Error: {error}</div> : null}
      </header>

      <main className="admin-grid">
        {tab === "verifications" && renderVerifications}
        {tab === "disputes" && renderDisputes}
        {tab === "flags" && renderFlags}
        {tab === "selfies" && renderSelfies}
        {tab === "selfies" && renderDangerZone}
      </main>
    </div>
  );
};
