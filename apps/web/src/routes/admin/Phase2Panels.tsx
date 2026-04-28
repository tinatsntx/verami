import { useCallback, useEffect, useMemo, useState } from "react";

import { HttpError, getJSON, postJSON } from "../../api/http";

type AdminBase = "/api/admin" | "/admin";
const ADMIN_BASES: AdminBase[] = ["/api/admin", "/admin"];

type TrustStatusItem = {
  key: string;
  label: string;
  mode: string;
  providerConfigured: boolean;
  providerName: string | null;
  memberClaim: string;
  health: "healthy" | "degraded" | "disabled";
  disabledReason: string | null;
  lastHealthCheckAt: string;
};

type TrustStatusResponse = {
  items: TrustStatusItem[];
  issues: Array<{ code: string; message: string }>;
};

type ModerationCaseSummary = {
  id: string;
  severity: string;
  status: string;
  assigneeAdminId: string | null;
  reportId: string | null;
  createdAt: string;
  slaWarnAt: string | null;
  slaDueAt: string | null;
  subjectUser: { id: string; email: string } | null;
  reporterUser: { id: string; email: string } | null;
};

type ModerationCaseDetail = ModerationCaseSummary & {
  resolutionSummary: string | null;
  subjectState: {
    moderationState: string;
    moderationReason: string | null;
    moderationUpdatedAt: string | null;
    selfieStatus: string;
    faceCheckStatus: string;
    launchMode: string | null;
  } | null;
  report: {
    id: string;
    reason: string | null;
    createdAt: string;
  } | null;
  events: Array<{
    id: string;
    type: string;
    actorId: string | null;
    note: string | null;
    createdAt: string;
  }>;
};

async function requestAdmin<T>(
  path: string,
  options: { method?: "GET" | "POST"; body?: unknown } = {},
): Promise<T> {
  let lastError: Error | null = null;

  for (const base of ADMIN_BASES) {
    const target = `${base}${path}`;
    try {
      if (options.method === "POST") {
        return await postJSON<T>(target, options.body);
      }
      return await getJSON<T>(target);
    } catch (err) {
      if (!(err instanceof HttpError)) {
        lastError = err instanceof Error ? err : new Error("Admin request failed");
        continue;
      }
      if (err.response.status === 404 && base === "/api/admin") {
        continue;
      }
      const fallbackMessage = `Request failed (${err.response.status})`;
      try {
        lastError = new Error((await err.response.text()) || fallbackMessage);
      } catch {
        lastError = new Error(fallbackMessage);
      }
      continue;
    }
  }

  throw lastError ?? new Error("Admin request failed");
}

type QueueBucket = "all" | "new" | "open" | "urgent" | "resolved";

function formatTimestamp(value: string | null | undefined): string {
  if (!value) {
    return "—";
  }
  return new Date(value).toLocaleString();
}

function formatRelativeAge(value: string): string {
  const diffMs = Math.max(0, Date.now() - new Date(value).getTime());
  const diffMinutes = Math.round(diffMs / (60 * 1000));
  if (diffMinutes < 60) {
    return `${diffMinutes}m ago`;
  }
  const diffHours = Math.round(diffMinutes / 60);
  if (diffHours < 48) {
    return `${diffHours}h ago`;
  }
  return `${Math.round(diffHours / 24)}d ago`;
}

function resolveSlaState(item: { status: string; slaWarnAt: string | null; slaDueAt: string | null }) {
  if (item.status === "RESOLVED") {
    return { label: "resolved", style: { background: "#ecfdf3", color: "#166534" } };
  }
  const now = Date.now();
  if (item.slaDueAt && new Date(item.slaDueAt).getTime() <= now) {
    return { label: "overdue", style: { background: "#fff1f2", color: "#b91c1c" } };
  }
  if (item.slaWarnAt && new Date(item.slaWarnAt).getTime() <= now) {
    return { label: "warning", style: { background: "#fffbeb", color: "#92400e" } };
  }
  return { label: "within SLA", style: { background: "#f0fdf4", color: "#166534" } };
}

export function TrustStatusPanel() {
  const [items, setItems] = useState<TrustStatusItem[]>([]);
  const [issues, setIssues] = useState<Array<{ code: string; message: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await requestAdmin<TrustStatusResponse>("/trust/status");
      setItems(response.items);
      setIssues(response.issues);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="admin-grid">
      {error ? <div className="admin-error">Error: {error}</div> : null}
      <div className="admin-actions">
        <button onClick={() => void load()} disabled={loading}>
          {loading ? "Refreshing..." : "Refresh trust status"}
        </button>
      </div>
      <div className="admin-table">
        <div className="admin-table__head" style={{ gridTemplateColumns: "1.4fr 1fr 0.8fr 1fr 1.2fr 2fr" }}>
          <span>Feature</span>
          <span>Mode</span>
          <span>Health</span>
          <span>Provider</span>
          <span>Last check</span>
          <span>Claim / reason</span>
        </div>
        {items.length ? (
          items.map((item) => (
            <div
              key={item.key}
              className="admin-table__row"
              style={{ gridTemplateColumns: "1.4fr 1fr 0.8fr 1fr 1.2fr 2fr" }}
            >
              <span>{item.label}</span>
              <span>{item.mode}</span>
              <span className={`badge badge-${item.health}`}>{item.health}</span>
              <span>{item.providerConfigured ? item.providerName ?? "configured" : "not configured"}</span>
              <span>{formatTimestamp(item.lastHealthCheckAt)}</span>
              <span>{item.disabledReason ?? item.memberClaim}</span>
            </div>
          ))
        ) : (
          <div className="admin-table__empty">No trust feature data yet.</div>
        )}
      </div>
      {issues.length ? (
        <div className="admin-error">
          {issues.map((issue) => (
            <p key={issue.code}>{issue.message}</p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function ModerationQueuePanel() {
  const [items, setItems] = useState<ModerationCaseSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ModerationCaseDetail | null>(null);
  const [bucket, setBucket] = useState<QueueBucket>("new");
  const [statusFilter, setStatusFilter] = useState("");
  const [severityFilter, setSeverityFilter] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadItems = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (bucket !== "all") params.set("bucket", bucket);
      if (statusFilter) params.set("status", statusFilter);
      if (severityFilter) params.set("severity", severityFilter);
      const response = await requestAdmin<{ items: ModerationCaseSummary[] }>(
        `/moderation/cases${params.toString() ? `?${params.toString()}` : ""}`,
      );
      setItems(response.items);
      if (!selectedId && response.items[0]) {
        setSelectedId(response.items[0].id);
      } else if (selectedId && !response.items.some((item) => item.id === selectedId)) {
        setSelectedId(response.items[0]?.id ?? null);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [bucket, selectedId, severityFilter, statusFilter]);

  const loadDetail = useCallback(async (caseId: string) => {
    try {
      const response = await requestAdmin<{ item: ModerationCaseDetail }>(`/moderation/cases/${caseId}`);
      setDetail(response.item);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  useEffect(() => {
    if (selectedId) {
      void loadDetail(selectedId);
    } else {
      setDetail(null);
    }
  }, [loadDetail, selectedId]);

  const mutateCase = useCallback(
    async (path: string, body: unknown) => {
      if (!selectedId) return;
      setBusy(true);
      setError(null);
      try {
        await requestAdmin(path, { method: "POST", body });
        await loadItems();
        await loadDetail(selectedId);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setBusy(false);
      }
    },
    [loadDetail, loadItems, selectedId],
  );

  const bucketButtons = useMemo(
    () =>
      [
        { key: "new", label: "New" },
        { key: "open", label: "Open" },
        { key: "urgent", label: "Urgent" },
        { key: "resolved", label: "Resolved" },
        { key: "all", label: "All" },
      ] satisfies Array<{ key: QueueBucket; label: string }>,
    [],
  );

  return (
    <div className="admin-grid" style={{ gridTemplateColumns: "1.2fr 1fr" }}>
      <div className="admin-card">
        <div className="admin-card__header">
          <h3>Moderation queue</h3>
          <p className="admin-card__desc">Triage, assign, and action member reports.</p>
        </div>
        <div className="admin-actions">
          {bucketButtons.map((entry) => (
            <button
              key={entry.key}
              type="button"
              onClick={() => setBucket(entry.key)}
              style={{
                background: bucket === entry.key ? "#111827" : "#f9fafb",
                color: bucket === entry.key ? "#fff" : "#111827",
              }}
            >
              {entry.label}
            </button>
          ))}
        </div>
        <div className="admin-actions">
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="">All statuses</option>
            <option value="NEW">New</option>
            <option value="OPEN">Open</option>
            <option value="REOPENED">Reopened</option>
            <option value="RESOLVED">Resolved</option>
          </select>
          <select value={severityFilter} onChange={(event) => setSeverityFilter(event.target.value)}>
            <option value="">All severities</option>
            <option value="LOW">Low</option>
            <option value="MEDIUM">Medium</option>
            <option value="HIGH">High</option>
            <option value="CRITICAL">Critical</option>
          </select>
          <button onClick={() => void loadItems()} disabled={loading}>
            {loading ? "Refreshing..." : "Refresh queue"}
          </button>
        </div>
        {error ? <div className="admin-error">Error: {error}</div> : null}
        <div className="admin-table">
          <div className="admin-table__head" style={{ gridTemplateColumns: "0.9fr 0.9fr 1.3fr 1.1fr 1.5fr" }}>
            <span>Severity</span>
            <span>Status</span>
            <span>Subject</span>
            <span>Assignee</span>
            <span>Age / SLA</span>
          </div>
          {items.length ? (
            items.map((item) => {
              const sla = resolveSlaState(item);
              return (
                <button
                  key={item.id}
                  type="button"
                  className="admin-table__row"
                  style={{
                    gridTemplateColumns: "0.9fr 0.9fr 1.3fr 1.1fr 1.5fr",
                    textAlign: "left",
                    background: selectedId === item.id ? "#f8fafc" : "transparent",
                  }}
                  onClick={() => setSelectedId(item.id)}
                >
                  <span className={`badge badge-${item.severity.toLowerCase()}`}>{item.severity}</span>
                  <span>{item.status}</span>
                  <span>{item.subjectUser?.email ?? item.subjectUser?.id ?? "Unknown"}</span>
                  <span>{item.assigneeAdminId ?? "Unassigned"}</span>
                  <span>
                    <div>{formatRelativeAge(item.createdAt)}</div>
                    <div className="muted">{formatTimestamp(item.slaDueAt)}</div>
                    <span className="badge" style={sla.style}>
                      {sla.label}
                    </span>
                  </span>
                </button>
              );
            })
          ) : (
            <div className="admin-table__empty">No moderation cases matched this filter.</div>
          )}
        </div>
      </div>

      <div className="admin-card">
        <div className="admin-card__header">
          <h3>Case detail</h3>
          <p className="admin-card__desc">Internal notes, moderation actions, and resolution.</p>
        </div>
        {detail ? (
            <div className="admin-grid">
              <div className="admin-user-meta">
                <strong>{detail.subjectUser?.email ?? "Unknown subject"}</strong>
                <span>Severity: {detail.severity}</span>
                <span>Status: {detail.status}</span>
                <span>Subject state: {detail.subjectState?.moderationState ?? "CLEAR"}</span>
                <span>Report reason: {detail.report?.reason ?? "n/a"}</span>
                <span>SLA due: {formatTimestamp(detail.slaDueAt)}</span>
              </div>
            <div className="admin-actions">
              <button disabled={busy} onClick={() => void mutateCase(`/moderation/cases/${detail.id}/assign`, {})}>
                Assign to me
              </button>
              <button disabled={busy} onClick={() => void mutateCase(`/moderation/cases/${detail.id}/assign`, { assigneeAdminId: null })}>
                Unassign
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  const note = window.prompt("Internal note");
                  if (note?.trim()) {
                    void mutateCase(`/moderation/cases/${detail.id}/note`, { note: note.trim() });
                  }
                }}
              >
                Add note
              </button>
              <button disabled={busy} onClick={() => void mutateCase(`/moderation/cases/${detail.id}/action`, { action: "reverify_user" })}>
                Reverify user
              </button>
              <button disabled={busy} onClick={() => void mutateCase(`/moderation/cases/${detail.id}/action`, { action: "restrict_matching" })}>
                Restrict matching
              </button>
              <button disabled={busy} onClick={() => void mutateCase(`/moderation/cases/${detail.id}/action`, { action: "suspend_user" })}>
                Suspend
              </button>
              <button disabled={busy} onClick={() => void mutateCase(`/moderation/cases/${detail.id}/action`, { action: "clear_restrictions" })}>
                Clear restrictions
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  const summary = window.prompt("Resolution summary");
                  if (summary?.trim()) {
                    void mutateCase(`/moderation/cases/${detail.id}/resolve`, {
                      resolutionSummary: summary.trim(),
                    });
                  }
                }}
              >
                Resolve
              </button>
              <button disabled={busy} onClick={() => void mutateCase(`/moderation/cases/${detail.id}/reopen`, {})}>
                Reopen
              </button>
            </div>
            <div className="admin-table">
              <div className="admin-table__head" style={{ gridTemplateColumns: "1fr 1fr 2fr 1fr" }}>
                <span>Type</span>
                <span>Actor</span>
                <span>Note</span>
                <span>When</span>
              </div>
              {detail.events.length ? (
                detail.events.map((event) => (
                  <div
                    key={event.id}
                    className="admin-table__row"
                    style={{ gridTemplateColumns: "1fr 1fr 2fr 1fr" }}
                  >
                    <span>{event.type}</span>
                    <span>{event.actorId ?? "system"}</span>
                    <span>{event.note ?? "—"}</span>
                    <span>{new Date(event.createdAt).toLocaleString()}</span>
                  </div>
                ))
              ) : (
                <div className="admin-table__empty">No events yet.</div>
              )}
            </div>
          </div>
        ) : (
          <div className="admin-table__empty">Select a case to inspect it.</div>
        )}
      </div>
    </div>
  );
}

type PilotHealthResponse = {
  item: {
    readiness: {
      status: "green" | "yellow" | "red";
      recommendation: "pilot_go" | "pilot_go_with_restrictions" | "no_go";
      reasons: string[];
    };
    region: {
      regionKey: string;
      name: string;
      mode: "WAITLIST_ONLY" | "INVITE_ONLY" | "PUBLIC";
      regionEnabled: boolean;
      admitsPaused: boolean;
      invitesPaused: boolean;
      newMemberDailyCap: number | null;
      activeMemberCap: number | null;
      fallbackMessage: string | null;
      effectiveMode: string;
      effectiveLabel: string;
    };
    launch: {
      effectiveMode: string;
      effectiveLabel: string;
      recentChanges: Array<{
        id: string;
        actor: string;
        action: string;
        createdAt: string;
        effectiveLabel: string | null;
        notes: string | null;
      }>;
    };
  };
};

export function PilotControlsPanel() {
  const [form, setForm] = useState({
    regionKey: "",
    name: "",
    effectiveMode: "invite_only_small_cohort" as
      | "internal_only"
      | "invite_only_small_cohort"
      | "invite_only_expanded"
      | "waitlist_only"
      | "pilot_paused",
    mode: "INVITE_ONLY" as "WAITLIST_ONLY" | "INVITE_ONLY" | "PUBLIC",
    regionEnabled: true,
    admitsPaused: false,
    invitesPaused: false,
    newMemberDailyCap: "",
    activeMemberCap: "",
    fallbackMessage: "",
    readinessStatus: "red" as "green" | "yellow" | "red",
    readinessRecommendation: "no_go" as "pilot_go" | "pilot_go_with_restrictions" | "no_go",
    readinessReasons: [] as string[],
    currentEffectiveLabel: "",
    recentChanges: [] as PilotHealthResponse["item"]["launch"]["recentChanges"],
  });
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await requestAdmin<PilotHealthResponse>("/pilot/health");
      setForm({
        regionKey: response.item.region.regionKey,
        name: response.item.region.name,
        effectiveMode:
          response.item.launch.effectiveMode === "public_open"
            ? "invite_only_expanded"
            : (response.item.launch.effectiveMode as any),
        mode: response.item.region.mode,
        regionEnabled: response.item.region.regionEnabled,
        admitsPaused: response.item.region.admitsPaused,
        invitesPaused: response.item.region.invitesPaused,
        newMemberDailyCap: response.item.region.newMemberDailyCap?.toString() ?? "",
        activeMemberCap: response.item.region.activeMemberCap?.toString() ?? "",
        fallbackMessage: response.item.region.fallbackMessage ?? "",
        readinessStatus: response.item.readiness.status,
        readinessRecommendation: response.item.readiness.recommendation,
        readinessReasons: response.item.readiness.reasons,
        currentEffectiveLabel: response.item.launch.effectiveLabel,
        recentChanges: response.item.launch.recentChanges,
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = useCallback(async () => {
    if (!form.regionKey) return;
    setSaving(true);
    setError(null);
    try {
      await requestAdmin(`/pilot/${form.regionKey}/controls`, {
        method: "POST",
        body: {
          effectiveMode: form.effectiveMode,
          mode: form.mode,
          regionEnabled: form.regionEnabled,
          admitsPaused: form.admitsPaused,
          invitesPaused: form.invitesPaused,
          newMemberDailyCap: form.newMemberDailyCap.trim() ? Number(form.newMemberDailyCap) : null,
          activeMemberCap: form.activeMemberCap.trim() ? Number(form.activeMemberCap) : null,
          fallbackMessage: form.fallbackMessage.trim() || null,
        },
      });
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }, [form, load]);

  return (
    <div className="admin-card">
      <div className="admin-card__header">
        <h3>Launch controls</h3>
        <p className="admin-card__desc">Apply a named pilot state, then fine-tune the raw controls only when the preset needs an explicit override.</p>
      </div>
      {error ? <div className="admin-error">Error: {error}</div> : null}
      <div className="admin-user-meta">
        <strong>{form.currentEffectiveLabel || "Unknown launch state"}</strong>
        <span>{form.readinessRecommendation.replaceAll("_", " ")}</span>
        <span>{form.readinessReasons.join(" ") || "No readiness reasons reported."}</span>
      </div>
      <div className="admin-pilot__form">
        <label>
          Region
          <input type="text" value={form.name} disabled />
        </label>
        <label>
          Pilot state
          <select
            value={form.effectiveMode}
            onChange={(event) => setForm((prev) => ({ ...prev, effectiveMode: event.target.value as any }))}
          >
            <option value="internal_only">Internal only</option>
            <option value="invite_only_small_cohort">Invite only · small cohort</option>
            <option value="invite_only_expanded">Invite only · expanded</option>
            <option value="waitlist_only">Waitlist only</option>
            <option value="pilot_paused">Pilot paused</option>
          </select>
        </label>
        <label>
          Mode
          <select value={form.mode} onChange={(event) => setForm((prev) => ({ ...prev, mode: event.target.value as any }))}>
            <option value="WAITLIST_ONLY">Waitlist only</option>
            <option value="INVITE_ONLY">Invite only</option>
            <option value="PUBLIC">Public</option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={form.regionEnabled}
            onChange={(event) => setForm((prev) => ({ ...prev, regionEnabled: event.target.checked }))}
          />
          Region enabled
        </label>
        <label>
          <input
            type="checkbox"
            checked={form.admitsPaused}
            onChange={(event) => setForm((prev) => ({ ...prev, admitsPaused: event.target.checked }))}
          />
          Pause new admits
        </label>
        <label>
          <input
            type="checkbox"
            checked={form.invitesPaused}
            onChange={(event) => setForm((prev) => ({ ...prev, invitesPaused: event.target.checked }))}
          />
          Pause new invitations
        </label>
        <label>
          New member daily cap
          <input
            type="number"
            min={1}
            value={form.newMemberDailyCap}
            onChange={(event) => setForm((prev) => ({ ...prev, newMemberDailyCap: event.target.value }))}
          />
        </label>
        <label>
          Active member cap
          <input
            type="number"
            min={1}
            value={form.activeMemberCap}
            onChange={(event) => setForm((prev) => ({ ...prev, activeMemberCap: event.target.value }))}
          />
        </label>
        <label>
          Fallback message
          <textarea
            rows={3}
            value={form.fallbackMessage}
            onChange={(event) => setForm((prev) => ({ ...prev, fallbackMessage: event.target.value }))}
          />
        </label>
        <div className="admin-actions">
          <button onClick={() => void load()} disabled={loading}>
            {loading ? "Refreshing..." : "Refresh"}
          </button>
          <button onClick={() => void save()} disabled={saving}>
            {saving ? "Saving..." : "Save launch controls"}
          </button>
        </div>
      </div>
      <div className="admin-table">
        <div className="admin-table__head" style={{ gridTemplateColumns: "1.2fr 0.8fr 1.2fr 2fr" }}>
          <span>When</span>
          <span>Actor</span>
          <span>State</span>
          <span>Notes</span>
        </div>
        {form.recentChanges.length ? (
          form.recentChanges.map((change) => (
            <div
              key={change.id}
              className="admin-table__row"
              style={{ gridTemplateColumns: "1.2fr 0.8fr 1.2fr 2fr" }}
            >
              <span>{new Date(change.createdAt).toLocaleString()}</span>
              <span>{change.actor}</span>
              <span>{change.effectiveLabel ?? change.action}</span>
              <span>{change.notes ?? "—"}</span>
            </div>
          ))
        ) : (
          <div className="admin-table__empty">No launch-control changes recorded yet.</div>
        )}
      </div>
    </div>
  );
}
