import { useEffect, useMemo, useState } from "react";

type StakeItem = {
  id: string;
  userId: string | null;
  email: string | null;
  dateId: string | null;
  amountCents: number;
  status: string;
  createdAt: string;
  authExpiresAt: string | null;
  paypalAuthorizationId?: string | null;
  paypalOrderId?: string | null;
};

type MembershipItem = {
  id: string;
  email: string | null;
  planStatus: string;
  paypalSubscriptionId: string | null;
  updatedAt: string;
};

type IdentityItem = {
  id: string;
  email: string | null;
  phoneVerified: boolean;
  selfieStatus: string;
  selfieReviewReason: string | null;
  selfieUploadedAt: string | null;
};

type LoadState = "idle" | "loading" | "error";

async function fetchJson<T>(path: string): Promise<T> {
  const res = await fetch(path, { credentials: "include" });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export function OpsPage() {
  const [stakes, setStakes] = useState<StakeItem[]>([]);
  const [memberships, setMemberships] = useState<MembershipItem[]>([]);
  const [identity, setIdentity] = useState<IdentityItem[]>([]);
  const [identityFilter, setIdentityFilter] = useState<"unverified" | "pending" | "rejected">("pending");
  const [state, setState] = useState<LoadState>("idle");
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setState("loading");
    setError(null);
    try {
      const [stakesResp, membershipResp, identityResp] = await Promise.all([
        fetchJson<{ items: StakeItem[] }>("/api/admin/stakes/active"),
        fetchJson<{ items: MembershipItem[] }>("/api/admin/memberships/past-due"),
        fetchJson<{ items: IdentityItem[] }>(`/api/admin/identity?state=${identityFilter}`),
      ]);
      setStakes(stakesResp.items);
      setMemberships(membershipResp.items);
      setIdentity(identityResp.items);
      setState("idle");
    } catch (err) {
      console.error(err);
      setError((err as Error).message);
      setState("error");
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identityFilter]);

  const stakesRows = useMemo(
    () =>
      stakes.map((s) => (
        <tr key={s.id}>
          <td>{s.email ?? s.userId}</td>
          <td>{s.dateId ?? "—"}</td>
          <td>${(s.amountCents / 100).toFixed(2)}</td>
          <td>{s.status}</td>
          <td>{s.paypalAuthorizationId ?? "—"}</td>
          <td>{s.authExpiresAt ? new Date(s.authExpiresAt).toLocaleString() : "—"}</td>
        </tr>
      )),
    [stakes],
  );

  const membershipRows = useMemo(
    () =>
      memberships.map((m) => (
        <tr key={m.id}>
          <td>{m.email ?? "(no email)"}</td>
          <td>{m.planStatus}</td>
          <td>{m.paypalSubscriptionId ?? "—"}</td>
          <td>{new Date(m.updatedAt).toLocaleString()}</td>
        </tr>
      )),
    [memberships],
  );

  const identityRows = useMemo(
    () =>
      identity.map((u) => (
        <tr key={u.id}>
          <td>{u.email ?? "(no email)"}</td>
          <td>{u.phoneVerified ? "Verified" : "Unverified"}</td>
          <td>{u.selfieStatus}</td>
          <td>{u.selfieReviewReason ?? "—"}</td>
          <td>{u.selfieUploadedAt ? new Date(u.selfieUploadedAt).toLocaleString() : "—"}</td>
        </tr>
      )),
    [identity],
  );

  return (
    <div className="ops-shell">
      <style>{opsStyles}</style>
      <header className="ops-header">
        <div>
          <p className="ops-kicker">Ops</p>
          <h1>Pilot support dashboard</h1>
          <p className="muted">See stakes, memberships, and identity at a glance.</p>
        </div>
        <div className="ops-actions">
          <label className="filter">
            Identity filter
            <select value={identityFilter} onChange={(e) => setIdentityFilter(e.target.value as any)}>
              <option value="pending">Pending</option>
              <option value="unverified">Unverified</option>
              <option value="rejected">Rejected</option>
            </select>
          </label>
          <button onClick={() => void load()} disabled={state === "loading"}>
            Refresh
          </button>
        </div>
      </header>

      {error ? <div className="ops-error">Error: {error}</div> : null}

      <section className="ops-grid">
        <div className="ops-card">
          <div className="ops-card__header">
            <h2>Active stakes</h2>
            <p className="muted">Pending approval or authorized holds.</p>
          </div>
          <div className="ops-table-wrapper">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Date</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Auth ID</th>
                  <th>Auth expires</th>
                </tr>
              </thead>
              <tbody>{stakesRows.length ? stakesRows : <tr><td colSpan={6}>No active stakes.</td></tr>}</tbody>
            </table>
          </div>
        </div>

        <div className="ops-card">
          <div className="ops-card__header">
            <h2>Past-due memberships</h2>
            <p className="muted">Users needing billing attention.</p>
          </div>
          <div className="ops-table-wrapper">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Status</th>
                  <th>Subscription</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {membershipRows.length ? membershipRows : <tr><td colSpan={4}>No past-due users.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>

        <div className="ops-card">
          <div className="ops-card__header">
            <h2>Identity</h2>
            <p className="muted">Phone and selfie state.</p>
          </div>
          <div className="ops-table-wrapper">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Phone</th>
                  <th>Selfie</th>
                  <th>Reason</th>
                  <th>Uploaded</th>
                </tr>
              </thead>
              <tbody>
                {identityRows.length ? identityRows : <tr><td colSpan={5}>No users found.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}

const opsStyles = `
  .ops-shell { padding: 2rem; display: grid; gap: 1rem; }
  .ops-header { display: flex; justify-content: space-between; align-items: flex-end; gap: 1rem; flex-wrap: wrap; }
  .ops-kicker { text-transform: uppercase; letter-spacing: 0.08em; font-weight: 700; color: #0ea5e9; margin: 0; }
  .muted { color: #6b7280; }
  .ops-actions { display: flex; gap: 0.75rem; align-items: center; flex-wrap: wrap; }
  .ops-actions button { padding: 0.55rem 0.9rem; border-radius: 8px; border: 1px solid #e5e7eb; background: #111827; color: #fff; cursor: pointer; }
  .filter { display: grid; gap: 0.25rem; font-size: 0.9rem; color: #111827; }
  .filter select { padding: 0.45rem 0.6rem; border-radius: 8px; border: 1px solid #e5e7eb; }
  .ops-grid { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); }
  .ops-card { border: 1px solid #e5e7eb; border-radius: 12px; padding: 1rem; background: #fff; display: grid; gap: 0.75rem; }
  .ops-card__header h2 { margin: 0; }
  .ops-card__header p { margin: 0; }
  .ops-table-wrapper { overflow-x: auto; }
  .ops-table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
  .ops-table th, .ops-table td { padding: 0.45rem 0.35rem; border-bottom: 1px solid #e5e7eb; text-align: left; }
  .ops-error { border: 1px solid #fecdd3; background: #fff1f2; color: #b91c1c; padding: 0.75rem 1rem; border-radius: 10px; }
`;
