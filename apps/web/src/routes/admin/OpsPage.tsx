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

type MatchOpsKpi = {
  date: string;
  computedAt: string;
  windowDays: number;
  verifiedActiveUsers: number;
  chatsOpened: number;
  matchesWithFirstMessage: number;
  dateStakeAuthorizations: number;
  successfulDates: number;
  noShowOrFailedDates: number;
  positiveFeedbackCount: number;
  hardNoFeedbackCount: number;
  successfulDatesPer100VerifiedActiveUsers: number | null;
};

type MatchOpsAlert = {
  key: string;
  title: string;
  status: "healthy" | "watch" | "alert" | "insufficient_data";
  value: number | null;
  unit: "percent";
  direction: "below" | "above";
  watchThreshold: number;
  alertThreshold: number;
  summary: string;
};

type MatchOpsMetrics = {
  latest: MatchOpsKpi | null;
  trend: MatchOpsKpi[];
  derivedRates: {
    chatOpenRatePer100VerifiedActiveUsers: number | null;
    firstMessageRate: number | null;
    successfulDateRate: number | null;
    noShowRate: number | null;
  };
  alerts: MatchOpsAlert[];
};

type MatchRankingAllocation = {
  variant: string;
  weight: number;
  baseVariant: string;
  rcfaRankingEnabled: boolean;
};

type MatchRankingRollout = {
  key: string;
  featureFlags: {
    experimentsEnabled: boolean;
    rcfaEnabled: boolean;
    rcfaMatchRankingEnabled: boolean;
    rcfaExplanationsEnabled: boolean;
  };
  canonicalBackend: {
    service: string;
    legacyService: string;
  };
  experiment: {
    id: string;
    key: string;
    active: boolean;
    startAt: string | null;
    endAt: string | null;
    allocation: MatchRankingAllocation[];
  } | null;
  assignments: Array<{
    variant: string;
    count: number;
  }>;
  exposures: Array<{
    variant: string;
    count: number;
  }>;
  outcomes: Array<{
    variant: string;
    type: string;
    count: number;
  }>;
};

type TrustFeatureStatus = {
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

type PilotHealthAlert = {
  key: string;
  title: string;
  status: "healthy" | "watch" | "alert";
  value: number;
  threshold: number;
  summary: string;
};

type PilotHealthSnapshot = {
  generatedAt: string;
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
  };
  waitlist: {
    total: number;
    last7d: number;
  };
  invites: {
    created: number;
    redeemed: number;
    active: number;
  };
  members: {
    usersInScope: number;
    active: number;
    newToday: number;
  };
  verificationFunnel: {
    intakeComplete: number;
    phoneVerified: number;
    selfieApproved: number;
    rcfaCompleted: number;
    matchable: number;
  };
  trust: TrustFeatureStatus[];
  moderation: {
    openCases: number;
    urgentCases: number;
    casesLast7d: number;
    reportsLast7d: number;
    severityMix: {
      low: number;
      medium: number;
      high: number;
      critical: number;
    };
  };
  concierge: {
    threads: number;
    backlogThreads: number;
    userMessages24h: number;
    assistantMessages24h: number;
    fallbackResponses24h: number;
    modelResponses24h: number;
    averageLatencyMs24h: number | null;
  };
  stakes: {
    activeIntents: number;
    releasedBothLast7d: number;
    failedLast7d: number;
  };
  privacy: {
    dueCounts: {
      chemistryPhotosDue: number;
      faceCheckMediaDue: number;
      selfieSessionsDue: number;
      exportsDue: number;
      pendingDeletionRequests: number;
      blockedDeletionRequests: number;
      readyExports: number;
    };
    backlog: {
      oldestPendingDeletionAgeHours: number;
      oldestReadyExportAgeHours: number;
    };
    latestJobs: {
      purge: { status: string; completedAt: string | null } | null;
      accountDeletion: { status: string; completedAt: string | null } | null;
    };
  };
  alerts: PilotHealthAlert[];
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
  const [matchOps, setMatchOps] = useState<MatchOpsMetrics | null>(null);
  const [rankingRollout, setRankingRollout] = useState<MatchRankingRollout | null>(null);
  const [pilotHealth, setPilotHealth] = useState<PilotHealthSnapshot | null>(null);
  const [identityFilter, setIdentityFilter] = useState<"unverified" | "pending" | "rejected">("pending");
  const [state, setState] = useState<LoadState>("idle");
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setState("loading");
    setError(null);
    try {
      const [stakesResp, membershipResp, identityResp, matchOpsResp, rolloutResp, pilotHealthResp] = await Promise.all([
        fetchJson<{ items: StakeItem[] }>("/api/admin/stakes/active"),
        fetchJson<{ items: MembershipItem[] }>("/api/admin/memberships/past-due"),
        fetchJson<{ items: IdentityItem[] }>(`/api/admin/identity?state=${identityFilter}`),
        fetchJson<{ ok: true; metrics: MatchOpsMetrics }>("/api/admin/match-ops/metrics?limit=7"),
        fetchJson<{ ok: true } & MatchRankingRollout>("/api/admin/experiments/match-ranking/rollout"),
        fetchJson<{ item: PilotHealthSnapshot }>("/api/admin/pilot/health"),
      ]);
      setStakes(stakesResp.items);
      setMemberships(membershipResp.items);
      setIdentity(identityResp.items);
      setMatchOps(matchOpsResp.metrics);
      setRankingRollout(rolloutResp);
      setPilotHealth(pilotHealthResp.item);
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

  const matchTrendRows = useMemo(
    () =>
      (matchOps?.trend ?? []).map((item) => (
        <tr key={item.date}>
          <td>{new Date(item.date).toLocaleDateString()}</td>
          <td>{item.verifiedActiveUsers}</td>
          <td>{item.chatsOpened}</td>
          <td>{item.matchesWithFirstMessage}</td>
          <td>{item.dateStakeAuthorizations}</td>
          <td>{item.successfulDates}</td>
          <td>{item.noShowOrFailedDates}</td>
          <td>{item.successfulDatesPer100VerifiedActiveUsers?.toFixed(2) ?? "n/a"}</td>
        </tr>
      )),
    [matchOps],
  );

  const latestMatchOps = matchOps?.latest ?? null;
  const matchOpsAlerts = useMemo(() => matchOps?.alerts ?? [], [matchOps]);
  const rolloutAllocationRows = useMemo(
    () =>
      (rankingRollout?.experiment?.allocation ?? []).map((entry) => {
        const exposures = rankingRollout?.exposures.find((item) => item.variant === entry.variant)?.count ?? 0;
        const successfulDates =
          rankingRollout?.outcomes.find(
            (item) => item.variant === entry.variant && item.type === "successful_date",
          )?.count ?? 0;
        return (
          <tr key={entry.variant}>
            <td>{entry.variant}</td>
            <td>{entry.baseVariant}</td>
            <td>{entry.rcfaRankingEnabled ? "RCFA on" : "RCFA off"}</td>
            <td>{entry.weight}</td>
            <td>{exposures}</td>
            <td>{successfulDates}</td>
          </tr>
        );
      }),
    [rankingRollout],
  );

  const matchOpsAlertCards = useMemo(
    () =>
      matchOpsAlerts.map((alert) => (
        <div key={alert.key} className={`ops-kpi ops-kpi--${alert.status}`}>
          <span>{alert.title}</span>
          <strong>{alert.value == null ? "n/a" : `${alert.value.toFixed(2)}%`}</strong>
          <small>
            {alert.summary} Watch {alert.watchThreshold}% · Alert {alert.alertThreshold}%
          </small>
        </div>
      )),
    [matchOpsAlerts],
  );

  const pilotHealthAlertCards = useMemo(
    () =>
      (pilotHealth?.alerts ?? []).map((alert) => (
        <div key={alert.key} className={`ops-kpi ops-kpi--${alert.status}`}>
          <span>{alert.title}</span>
          <strong>{alert.value}</strong>
          <small>
            {alert.summary} Threshold {alert.threshold}
          </small>
        </div>
      )),
    [pilotHealth],
  );

  const trustRows = useMemo(
    () =>
      (pilotHealth?.trust ?? []).map((item) => (
        <tr key={item.key}>
          <td>{item.label}</td>
          <td>{item.mode}</td>
          <td>{item.health}</td>
          <td>{item.providerConfigured ? item.providerName ?? "Configured" : "Not configured"}</td>
          <td>{new Date(item.lastHealthCheckAt).toLocaleString()}</td>
          <td>{item.disabledReason ?? item.memberClaim}</td>
        </tr>
      )),
    [pilotHealth],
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
        <div className="ops-card ops-card--wide">
          <div className="ops-card__header">
            <h2>Pilot health snapshot</h2>
            <p className="muted">One view for launch controls, funnel health, moderation load, concierge usage, and retention.</p>
          </div>
          {pilotHealth ? (
            <>
              <div className="ops-kpi-grid">
                <div className="ops-kpi">
                  <span>Region</span>
                  <strong>{pilotHealth.region.name}</strong>
                  <small>{pilotHealth.region.regionKey.toUpperCase()} · {pilotHealth.region.mode}</small>
                </div>
                <div className="ops-kpi">
                  <span>Region enabled</span>
                  <strong>{pilotHealth.region.regionEnabled ? "Yes" : "No"}</strong>
                  <small>Admits {pilotHealth.region.admitsPaused ? "paused" : "open"} · Invites {pilotHealth.region.invitesPaused ? "paused" : "open"}</small>
                </div>
                <div className="ops-kpi">
                  <span>Waitlist</span>
                  <strong>{pilotHealth.waitlist.total}</strong>
                  <small>{pilotHealth.waitlist.last7d} new in last 7 days</small>
                </div>
                <div className="ops-kpi">
                  <span>Invites</span>
                  <strong>{pilotHealth.invites.redeemed}</strong>
                  <small>{pilotHealth.invites.active} active / {pilotHealth.invites.created} created</small>
                </div>
                <div className="ops-kpi">
                  <span>Active members</span>
                  <strong>{pilotHealth.members.active}</strong>
                  <small>{pilotHealth.members.newToday} new today</small>
                </div>
                <div className="ops-kpi">
                  <span>Matchable members</span>
                  <strong>{pilotHealth.verificationFunnel.matchable}</strong>
                  <small>{pilotHealth.verificationFunnel.selfieApproved} passed phone + photo review</small>
                </div>
              </div>
              {pilotHealth.region.fallbackMessage ? (
                <div className="ops-note">
                  Fallback message: {pilotHealth.region.fallbackMessage}
                </div>
              ) : null}
              <div className="ops-note">Snapshot generated {new Date(pilotHealth.generatedAt).toLocaleString()}</div>
              {pilotHealthAlertCards.length ? <div className="ops-kpi-grid">{pilotHealthAlertCards}</div> : null}
            </>
          ) : (
            <p className="muted">Pilot health is not available yet.</p>
          )}
        </div>

        <div className="ops-card ops-card--wide">
          <div className="ops-card__header">
            <h2>Verification, moderation, and concierge</h2>
            <p className="muted">Operator-facing trust and support state.</p>
          </div>
          {pilotHealth ? (
            <div className="ops-kpi-grid">
              <div className="ops-kpi">
                <span>Intake complete</span>
                <strong>{pilotHealth.verificationFunnel.intakeComplete}</strong>
                <small>{pilotHealth.verificationFunnel.phoneVerified} phone verified · {pilotHealth.verificationFunnel.rcfaCompleted} RCFA complete</small>
              </div>
              <div className="ops-kpi">
                <span>Moderation queue</span>
                <strong>{pilotHealth.moderation.openCases}</strong>
                <small>{pilotHealth.moderation.urgentCases} urgent · {pilotHealth.moderation.reportsLast7d} reports last 7 days</small>
              </div>
              <div className="ops-kpi">
                <span>Concierge load</span>
                <strong>{pilotHealth.concierge.userMessages24h}</strong>
                <small>{pilotHealth.concierge.backlogThreads} backlog threads · avg {pilotHealth.concierge.averageLatencyMs24h ?? "n/a"} ms</small>
              </div>
              <div className="ops-kpi">
                <span>Fallback responses</span>
                <strong>{pilotHealth.concierge.fallbackResponses24h}</strong>
                <small>{pilotHealth.concierge.modelResponses24h} model responses in last 24h</small>
              </div>
              <div className="ops-kpi">
                <span>Stake outcomes</span>
                <strong>{pilotHealth.stakes.releasedBothLast7d}</strong>
                <small>{pilotHealth.stakes.failedLast7d} failed in last 7 days</small>
              </div>
              <div className="ops-kpi">
                <span>Retention backlog</span>
                <strong>{pilotHealth.privacy.dueCounts.exportsDue + pilotHealth.privacy.dueCounts.pendingDeletionRequests}</strong>
                <small>{pilotHealth.privacy.dueCounts.readyExports} ready exports · {pilotHealth.privacy.dueCounts.blockedDeletionRequests} blocked deletions</small>
              </div>
            </div>
          ) : (
            <p className="muted">Trust ops metrics are not available yet.</p>
          )}
        </div>

        <div className="ops-card ops-card--wide">
          <div className="ops-card__header">
            <h2>Trust registry</h2>
            <p className="muted">Explicit production mode for each trust-sensitive feature.</p>
          </div>
          <div className="ops-table-wrapper">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>Feature</th>
                  <th>Mode</th>
                  <th>Health</th>
                  <th>Provider</th>
                  <th>Last check</th>
                  <th>Member claim / reason</th>
                </tr>
              </thead>
              <tbody>{trustRows.length ? trustRows : <tr><td colSpan={6}>No trust registry data yet.</td></tr>}</tbody>
            </table>
          </div>
        </div>

        <div className="ops-card ops-card--wide">
          <div className="ops-card__header">
            <h2>Match operating system</h2>
            <p className="muted">North-star and closed-loop conversion trend.</p>
          </div>
          {latestMatchOps ? (
            <div className="ops-kpi-grid">
              <div className="ops-kpi">
                <span>Successful dates / 100 verified actives</span>
                <strong>{latestMatchOps.successfulDatesPer100VerifiedActiveUsers?.toFixed(2) ?? "n/a"}</strong>
              </div>
              <div className="ops-kpi">
                <span>Verified active users</span>
                <strong>{latestMatchOps.verifiedActiveUsers}</strong>
              </div>
              <div className="ops-kpi">
                <span>Chats opened</span>
                <strong>{latestMatchOps.chatsOpened}</strong>
              </div>
              <div className="ops-kpi">
                <span>First-message matches</span>
                <strong>{latestMatchOps.matchesWithFirstMessage}</strong>
              </div>
              <div className="ops-kpi">
                <span>Date stake authorizations</span>
                <strong>{latestMatchOps.dateStakeAuthorizations}</strong>
              </div>
              <div className="ops-kpi">
                <span>Successful dates</span>
                <strong>{latestMatchOps.successfulDates}</strong>
              </div>
              <div className="ops-kpi">
                <span>No-show or failed dates</span>
                <strong>{latestMatchOps.noShowOrFailedDates}</strong>
              </div>
              <div className="ops-kpi">
                <span>Last refresh</span>
                <strong>{new Date(latestMatchOps.computedAt).toLocaleString()}</strong>
              </div>
            </div>
          ) : (
            <p className="muted">No match KPI snapshot available yet.</p>
          )}
          {matchOpsAlertCards.length ? <div className="ops-kpi-grid">{matchOpsAlertCards}</div> : null}
          <div className="ops-table-wrapper">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Verified actives</th>
                  <th>Chats opened</th>
                  <th>First messages</th>
                  <th>Stake auths</th>
                  <th>Successful dates</th>
                  <th>No-shows</th>
                  <th>Dates / 100</th>
                </tr>
              </thead>
              <tbody>{matchTrendRows.length ? matchTrendRows : <tr><td colSpan={8}>No trend data yet.</td></tr>}</tbody>
            </table>
          </div>
        </div>

        <div className="ops-card ops-card--wide">
          <div className="ops-card__header">
            <h2>Ranking rollout</h2>
            <p className="muted">Experiment status, RCFA gating, and the canonical backend spine.</p>
          </div>
          <div className="ops-kpi-grid">
            <div className="ops-kpi">
              <span>Experiment key</span>
              <strong>{rankingRollout?.key ?? "n/a"}</strong>
            </div>
            <div className="ops-kpi">
              <span>Experiment active</span>
              <strong>{rankingRollout?.experiment?.active ? "Yes" : "No"}</strong>
            </div>
            <div className="ops-kpi">
              <span>RCFA ranking env flag</span>
              <strong>{rankingRollout?.featureFlags.rcfaMatchRankingEnabled ? "On" : "Experiment only"}</strong>
            </div>
            <div className="ops-kpi">
              <span>RCFA explanations</span>
              <strong>{rankingRollout?.featureFlags.rcfaExplanationsEnabled ? "On" : "Off"}</strong>
            </div>
            <div className="ops-kpi">
              <span>Canonical backend</span>
              <strong>{rankingRollout?.canonicalBackend.service ?? "apps/backend"}</strong>
            </div>
            <div className="ops-kpi">
              <span>Legacy surface</span>
              <strong>{rankingRollout?.canonicalBackend.legacyService ?? "packages/api"}</strong>
            </div>
          </div>
          <div className="ops-table-wrapper">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>Variant</th>
                  <th>Base ranker</th>
                  <th>RCFA</th>
                  <th>Weight</th>
                  <th>Exposures</th>
                  <th>Successful dates</th>
                </tr>
              </thead>
              <tbody>{rolloutAllocationRows.length ? rolloutAllocationRows : <tr><td colSpan={6}>No rollout configured.</td></tr>}</tbody>
            </table>
          </div>
        </div>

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
  .ops-card--wide { grid-column: 1 / -1; }
  .ops-card__header h2 { margin: 0; }
  .ops-card__header p { margin: 0; }
  .ops-kpi-grid { display: grid; gap: 0.75rem; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); }
  .ops-kpi { border: 1px solid #e5e7eb; border-radius: 10px; padding: 0.75rem; display: grid; gap: 0.35rem; }
  .ops-kpi span { color: #6b7280; font-size: 0.8rem; }
  .ops-kpi strong { color: #111827; font-size: 1.25rem; }
  .ops-kpi small { color: #475569; line-height: 1.35; }
  .ops-kpi--alert { border-color: #fca5a5; background: #fff1f2; }
  .ops-kpi--watch { border-color: #fcd34d; background: #fffbeb; }
  .ops-kpi--healthy { border-color: #86efac; background: #f0fdf4; }
  .ops-kpi--insufficient_data { border-color: #cbd5e1; background: #f8fafc; }
  .ops-note { border: 1px solid #e5e7eb; background: #f8fafc; border-radius: 10px; padding: 0.75rem; color: #334155; }
  .ops-table-wrapper { overflow-x: auto; }
  .ops-table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
  .ops-table th, .ops-table td { padding: 0.45rem 0.35rem; border-bottom: 1px solid #e5e7eb; text-align: left; }
  .ops-error { border: 1px solid #fecdd3; background: #fff1f2; color: #b91c1c; padding: 0.75rem 1rem; border-radius: 10px; }
`;
