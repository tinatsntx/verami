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

type ReadinessStatus = "green" | "yellow" | "red";

type PilotWindowKpis = {
  invitesSent: number;
  invitesRedeemed: number;
  waitlistEntries: number;
  onboardingStarts: number;
  onboardingCompleted: number;
  onboardingCompletionRate: number | null;
  verificationStarts: number;
  verificationCompleted: number;
  verificationStartRate: number | null;
  verificationCompletionRate: number | null;
  reportsCreated: number;
  reportsEscalated: number;
  privacyExportRequests: number;
  deletionRequests: number;
};

type LaunchChange = {
  id: string;
  actor: string;
  action: string;
  createdAt: string;
  rawMode: string | null;
  effectiveMode: string | null;
  effectiveLabel: string | null;
  notes: string | null;
};

type LaunchPreset = {
  effectiveMode: string;
  mode: "WAITLIST_ONLY" | "INVITE_ONLY" | "PUBLIC";
  regionEnabled: boolean;
  admitsPaused: boolean;
  invitesPaused: boolean;
  newMemberDailyCap: number | null;
  activeMemberCap: number | null;
  fallbackMessage: string | null;
};

type CronTaskHealth = {
  key: string;
  label: string;
  status: "healthy" | "watch" | "alert";
  lastSuccessAt: string | null;
  lastAttemptAt: string | null;
  backlogCount: number;
  errorCount: number;
  staleMinutes: number | null;
  summary: string;
};

type ReleaseSignoffRecord = {
  schemaVersion: "phase_2_6";
  reviewer: string;
  environmentLabel: string;
  commitSha: string;
  apiUrl: string;
  webUrl: string;
  migrationVersion: string;
  attestation: {
    operatorName: string;
    approverName: string;
    startedAt: string;
    endedAt: string;
    correctUrlsConfirmed: boolean;
    correctLaunchModeConfirmed: boolean;
    expectedLaunchMode: string;
    observedLaunchMode: string | null;
    notes: string | null;
    evidenceLinks: string[];
  };
  workerHealth: {
    status: ReadinessStatus;
    notes: string | null;
    lastHeartbeatAt: string | null;
    lastProcessedJobAt: string | null;
    backlogCount: number;
    failedCount: number;
  };
  cronHealth: {
    status: ReadinessStatus;
    notes: string | null;
    staleTaskCount: number;
    taskCount: number;
  };
  protectedHealth: {
    readinessStatus: ReadinessStatus;
    readinessRecommendation: "pilot_go" | "pilot_go_with_restrictions" | "no_go";
    readinessReasons: string[];
    worker: {
      status: ReadinessStatus;
      notes: string | null;
      summary: string | null;
      lastHeartbeatAt: string | null;
      lastProcessedJobAt: string | null;
      backlogCount: number;
      failedCount: number;
      oldestBacklogAgeMinutes: number | null;
    };
    cron: {
      status: ReadinessStatus;
      notes: string | null;
      summary: string | null;
      tasks: Array<{
        key: string;
        label: string;
        status: ReadinessStatus;
        lastSuccessAt: string | null;
        lastAttemptAt: string | null;
        backlogCount: number;
        errorCount: number;
        staleMinutes: number | null;
        summary: string | null;
      }>;
    };
  };
  commands: Array<{
    name: string;
    status: "passed" | "failed" | "skipped" | "not_run";
    output: string | null;
    required: boolean;
  }>;
  manualChecks: {
    memberLoginLaunchGate: { status: string; notes: string | null; evidenceLinks: string[] };
    inviteWaitlistPath: { status: string; notes: string | null; evidenceLinks: string[] };
    verificationStatusSurface: { status: string; notes: string | null; evidenceLinks: string[] };
    privacyExport: { status: string; notes: string | null; evidenceLinks: string[] };
    privacyDeletion: { status: string; notes: string | null; evidenceLinks: string[] };
    reportToModerationCase: { status: string; notes: string | null; evidenceLinks: string[] };
    adminOpsVisibility: { status: string; notes: string | null; evidenceLinks: string[] };
    workerCronHealthVisibility: { status: string; notes: string | null; evidenceLinks: string[] };
    launchModeAuditTrail: { status: string; notes: string | null; evidenceLinks: string[] };
  };
  requiredDrills: {
    totalRequired: number;
    completed: number;
    failed: number;
    missing: string[];
    items: Array<{
      drillKey: string;
      status: "completed" | "failed" | "pending";
      environmentLabel: string;
      operatorName: string;
      reviewerName: string;
      triggerMethod: string;
      observedState: string;
      actionTaken: string;
      recoveryConfirmed: string;
      evidenceLinks: string[];
      followUpNotes: string | null;
      recordedAt: string;
    }>;
  };
  preflight: {
    executedAt: string;
    environmentTag: string;
    expectedLaunchMode: string;
    safeLiveTestingConfirmed: boolean;
    safeDatabaseConfirmed: boolean;
    requiredEnvironment: string[];
    warnings: string[];
  };
  recommendation: "pilot_go" | "pilot_go_with_restrictions" | "no_go";
  summary: string | null;
  recordedAt: string;
};

type PilotHealthSnapshot = {
  generatedAt: string;
  readiness: {
    status: ReadinessStatus;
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
    admissionsOpen: boolean;
    invitesOpen: boolean;
    activationStartedAt: string | null;
    reasons: string[];
    recentChanges: LaunchChange[];
    suggestedPresets: LaunchPreset[];
  };
  kpis: {
    last24h: PilotWindowKpis;
    last7d: PilotWindowKpis;
  };
  waitlist: {
    total: number;
    last24h: number;
    last7d: number;
  };
  invites: {
    created: number;
    redeemed: number;
    active: number;
    last24h: number;
    last7d: number;
    redeemedLast24h: number;
    redeemedLast7d: number;
  };
  cohort: {
    currentTargetSize: number;
    maxBatchInvites: number;
    activationGate: {
      allowed: boolean;
      blockers: string[];
      staleAfterHours: number;
      latestSignoff: ReleaseSignoffRecord | null;
      drillSummary: {
        totalRequired: number;
        completed: number;
        failed: number;
        missing: string[];
        items: Array<{
          drillKey: string;
          status: "completed" | "failed" | "pending";
          environmentLabel: string;
          operatorName: string;
          reviewerName: string;
          triggerMethod: string;
          observedState: string;
          actionTaken: string;
          recoveryConfirmed: string;
          evidenceLinks: string[];
          followUpNotes: string | null;
          recordedAt: string;
        }>;
      };
    };
    recentBatches: Array<{
      id: string;
      name: string;
      source: string;
      createdAt: string;
      expiresAt: string | null;
      maxUses: number | null;
      redeemedCount: number;
      activeCount: number;
      createdByAdminId: string | null;
    }>;
  };
  members: {
    usersInScope: number;
    active: number;
    newToday: number;
    onboardingStarts24h: number;
    onboardingStarts7d: number;
  };
  verificationFunnel: {
    intakeComplete: number;
    phoneVerified: number;
    selfieApproved: number;
    rcfaCompleted: number;
    matchable: number;
    verificationStarts24h: number;
    verificationStarts7d: number;
    verificationCompleted24h: number;
    verificationCompleted7d: number;
  };
  trust: TrustFeatureStatus[];
  trustSummary: {
    manualReviewOnly: number;
    degraded: number;
    disabled: number;
  };
  moderation: {
    openCases: number;
    urgentCases: number;
    casesLast7d: number;
    reportsLast7d: number;
    reportsEscalated24h: number;
    reportsEscalated7d: number;
    medianOpenCaseAgeHours: number | null;
    slaBreaches: number;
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
  operations: {
    worker: {
      enabled: boolean;
      status: "healthy" | "watch" | "alert";
      summary: string;
      reasons: string[];
      unpublishedCount: number;
      failedCount: number;
      oldestUnpublishedAgeMinutes: number | null;
      lastHeartbeatAt: string | null;
      lastProcessedJobAt: string | null;
      latestPublishedAt: string | null;
      latestAttemptAt: string | null;
    };
    cron: {
      status: "healthy" | "watch" | "alert";
      summary: string;
      reasons: string[];
      tasks: CronTaskHealth[];
    };
    smoke: {
      status: ReadinessStatus;
      latest: ReleaseSignoffRecord | null;
    };
  };
  watchMode: {
    activationStartedAt: string | null;
    currentWindow: "pre_activation" | "day_0" | "hour_24_to_72" | "post_72h";
    freezeRecommended: boolean;
    ownerFields: {
      launchOwner: string | null;
      moderationOwner: string | null;
      privacyOwner: string | null;
    };
    abortThresholds: Array<{
      key: string;
      title: string;
      status: "healthy" | "watch" | "alert";
      value: number;
      threshold: number;
      summary: string;
    }>;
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

function readinessTone(status: ReadinessStatus): "healthy" | "watch" | "alert" {
  if (status === "green") return "healthy";
  if (status === "yellow") return "watch";
  return "alert";
}

function formatPercent(value: number | null): string {
  return value == null ? "n/a" : `${value.toFixed(2)}%`;
}

const releaseManualCheckLabels: Record<string, string> = {
  memberLoginLaunchGate: "Member login + launch gate",
  inviteWaitlistPath: "Invite and waitlist path",
  verificationStatusSurface: "Verification status surface",
  privacyExport: "Privacy export surface",
  privacyDeletion: "Privacy deletion surface",
  reportToModerationCase: "Report -> moderation case",
  adminOpsVisibility: "Admin ops visibility",
  workerCronHealthVisibility: "Worker / cron visibility",
  launchModeAuditTrail: "Launch mode audit trail",
};

const drillLabels: Record<string, string> = {
  verification_vendor_outage: "Verification vendor outage",
  report_spike: "Report spike",
  waitlist_only_mode: "Waitlist-only mode",
  worker_cron_stopped: "Worker / cron stopped",
  mistaken_invite_flood: "Mistaken invite flood",
  purge_backlog: "Purge backlog",
};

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

  const launchChangeRows = useMemo(
    () =>
      (pilotHealth?.launch.recentChanges ?? []).map((change) => (
        <tr key={change.id}>
          <td>{new Date(change.createdAt).toLocaleString()}</td>
          <td>{change.actor}</td>
          <td>{change.effectiveLabel ?? change.effectiveMode ?? "n/a"}</td>
          <td>{change.rawMode ?? "n/a"}</td>
          <td>{change.notes ?? "—"}</td>
        </tr>
      )),
    [pilotHealth],
  );

  const cronRows = useMemo(
    () =>
      (pilotHealth?.operations.cron.tasks ?? []).map((task) => (
        <tr key={task.key}>
          <td>{task.label}</td>
          <td>{task.status}</td>
          <td>{task.lastSuccessAt ? new Date(task.lastSuccessAt).toLocaleString() : "—"}</td>
          <td>{task.backlogCount}</td>
          <td>{task.errorCount}</td>
          <td>{task.summary}</td>
        </tr>
      )),
    [pilotHealth],
  );

  const manualCheckRows = useMemo(() => {
    const latest = pilotHealth?.operations.smoke.latest;
    if (!latest) {
      return [];
    }

    return Object.entries(latest.manualChecks).map(([key, value]) => (
      <tr key={key}>
        <td>{releaseManualCheckLabels[key] ?? key}</td>
        <td>{value.status}</td>
        <td>{value.notes ?? "—"}</td>
        <td>{value.evidenceLinks.length ? value.evidenceLinks.join(", ") : "—"}</td>
      </tr>
    ));
  }, [pilotHealth]);

  const drillRows = useMemo(
    () =>
      (pilotHealth?.cohort.activationGate.drillSummary.items ?? []).map((item) => (
        <tr key={item.drillKey}>
          <td>{drillLabels[item.drillKey] ?? item.drillKey}</td>
          <td>{item.status}</td>
          <td>{item.operatorName}</td>
          <td>{new Date(item.recordedAt).toLocaleString()}</td>
          <td>{item.evidenceLinks.length ? item.evidenceLinks.join(", ") : "—"}</td>
        </tr>
      )),
    [pilotHealth],
  );

  const cohortBatchRows = useMemo(
    () =>
      (pilotHealth?.cohort.recentBatches ?? []).map((batch) => (
        <tr key={batch.id}>
          <td>{batch.name}</td>
          <td>{batch.source}</td>
          <td>{batch.maxUses ?? "n/a"}</td>
          <td>{batch.redeemedCount}</td>
          <td>{new Date(batch.createdAt).toLocaleString()}</td>
        </tr>
      )),
    [pilotHealth],
  );

  const watchAbortCards = useMemo(
    () =>
      (pilotHealth?.watchMode.abortThresholds ?? []).map((trigger) => (
        <div key={trigger.key} className={`ops-kpi ops-kpi--${trigger.status}`}>
          <span>{trigger.title}</span>
          <strong>{trigger.value}</strong>
          <small>
            {trigger.summary} Threshold {trigger.threshold}
          </small>
        </div>
      )),
    [pilotHealth],
  );

  const kpiRows = useMemo(() => {
    if (!pilotHealth) {
      return [];
    }

    return [
      {
        label: "Invites sent",
        last24h: pilotHealth.kpis.last24h.invitesSent.toString(),
        last7d: pilotHealth.kpis.last7d.invitesSent.toString(),
      },
      {
        label: "Invites redeemed",
        last24h: pilotHealth.kpis.last24h.invitesRedeemed.toString(),
        last7d: pilotHealth.kpis.last7d.invitesRedeemed.toString(),
      },
      {
        label: "Waitlist entries",
        last24h: pilotHealth.kpis.last24h.waitlistEntries.toString(),
        last7d: pilotHealth.kpis.last7d.waitlistEntries.toString(),
      },
      {
        label: "Onboarding completion rate",
        last24h: formatPercent(pilotHealth.kpis.last24h.onboardingCompletionRate),
        last7d: formatPercent(pilotHealth.kpis.last7d.onboardingCompletionRate),
      },
      {
        label: "Verification start rate",
        last24h: formatPercent(pilotHealth.kpis.last24h.verificationStartRate),
        last7d: formatPercent(pilotHealth.kpis.last7d.verificationStartRate),
      },
      {
        label: "Verification completion rate",
        last24h: formatPercent(pilotHealth.kpis.last24h.verificationCompletionRate),
        last7d: formatPercent(pilotHealth.kpis.last7d.verificationCompletionRate),
      },
      {
        label: "Reports escalated",
        last24h: pilotHealth.kpis.last24h.reportsEscalated.toString(),
        last7d: pilotHealth.kpis.last7d.reportsEscalated.toString(),
      },
      {
        label: "Privacy requests",
        last24h: `${pilotHealth.kpis.last24h.privacyExportRequests} export / ${pilotHealth.kpis.last24h.deletionRequests} deletion`,
        last7d: `${pilotHealth.kpis.last7d.privacyExportRequests} export / ${pilotHealth.kpis.last7d.deletionRequests} deletion`,
      },
    ];
  }, [pilotHealth]);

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
            <h2>Launch readiness</h2>
            <p className="muted">Go or no-go state for the active pilot, with the effective launch mode and the reasons behind it.</p>
          </div>
          {pilotHealth ? (
            <>
              <div className={`ops-note ops-note--${readinessTone(pilotHealth.readiness.status)}`}>
                <strong>
                  {pilotHealth.readiness.recommendation.replaceAll("_", " ")} · {pilotHealth.launch.effectiveLabel}
                </strong>
                <div>{pilotHealth.readiness.reasons.join(" ") || "Pilot readiness is green."}</div>
              </div>
              <div className="ops-kpi-grid">
                <div className="ops-kpi">
                  <span>Region</span>
                  <strong>{pilotHealth.region.name}</strong>
                  <small>{pilotHealth.region.regionKey.toUpperCase()} · raw {pilotHealth.region.mode}</small>
                </div>
                <div className="ops-kpi">
                  <span>Effective launch mode</span>
                  <strong>{pilotHealth.launch.effectiveLabel}</strong>
                  <small>Admissions {pilotHealth.launch.admissionsOpen ? "open" : "closed"} · Invites {pilotHealth.launch.invitesOpen ? "open" : "closed"}</small>
                </div>
                <div className="ops-kpi">
                  <span>Active cohort</span>
                  <strong>{pilotHealth.members.active}</strong>
                  <small>{pilotHealth.members.newToday} new today · {pilotHealth.region.activeMemberCap ?? "n/a"} cap</small>
                </div>
                <div className="ops-kpi">
                  <span>Launch changes</span>
                  <strong>{pilotHealth.launch.recentChanges.length}</strong>
                  <small>Most recent {pilotHealth.launch.recentChanges[0] ? new Date(pilotHealth.launch.recentChanges[0].createdAt).toLocaleString() : "n/a"}</small>
                </div>
                <div className="ops-kpi">
                  <span>Live smoke</span>
                  <strong>{pilotHealth.operations.smoke.latest?.recommendation.replaceAll("_", " ") ?? "unrecorded"}</strong>
                  <small>{pilotHealth.operations.smoke.latest ? `Recorded ${new Date(pilotHealth.operations.smoke.latest.recordedAt).toLocaleString()}` : "No signoff record yet"}</small>
                </div>
                <div className="ops-kpi">
                  <span>Worker / cron</span>
                  <strong>{pilotHealth.operations.worker.status} / {pilotHealth.operations.cron.status}</strong>
                  <small>Backlog {pilotHealth.operations.worker.unpublishedCount} · {pilotHealth.operations.cron.tasks.length} cron tasks</small>
                </div>
              </div>
              {pilotHealth.launch.reasons.length ? (
                <div className="ops-note">
                  Launch controls: {pilotHealth.launch.reasons.join(" ")}
                </div>
              ) : null}
              {pilotHealth.region.fallbackMessage ? (
                <div className="ops-note">
                  Fallback message: {pilotHealth.region.fallbackMessage}
                </div>
              ) : null}
              {!pilotHealth.cohort.activationGate.allowed ? (
                <div className="ops-note ops-note--alert">
                  Cohort activation is blocked: {pilotHealth.cohort.activationGate.blockers.join(" ")}
                </div>
              ) : null}
              {pilotHealth.launch.activationStartedAt ? (
                <div className="ops-note">
                  Cohort watch window started {new Date(pilotHealth.launch.activationStartedAt).toLocaleString()}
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
            <h2>Release signoff and background jobs</h2>
            <p className="muted">Last live signoff result, worker backlog, and cron freshness from the same surface.</p>
          </div>
          {pilotHealth ? (
            <>
              <div className="ops-kpi-grid">
                <div className={`ops-kpi ops-kpi--${pilotHealth.operations.worker.status}`}>
                  <span>Worker</span>
                  <strong>{pilotHealth.operations.worker.status}</strong>
                  <small>{pilotHealth.operations.worker.summary}</small>
                </div>
                <div className={`ops-kpi ops-kpi--${pilotHealth.operations.cron.status}`}>
                  <span>Cron</span>
                  <strong>{pilotHealth.operations.cron.status}</strong>
                  <small>{pilotHealth.operations.cron.summary}</small>
                </div>
                <div className={`ops-kpi ops-kpi--${readinessTone(pilotHealth.operations.smoke.status)}`}>
                  <span>Latest signoff</span>
                  <strong>{pilotHealth.operations.smoke.latest?.recommendation.replaceAll("_", " ") ?? "missing"}</strong>
                  <small>{pilotHealth.operations.smoke.latest?.reviewer ? `${pilotHealth.operations.smoke.latest.reviewer} · ${new Date(pilotHealth.operations.smoke.latest.recordedAt).toLocaleString()}` : "No live signoff on record"}</small>
                </div>
                <div className="ops-kpi">
                  <span>Worker backlog</span>
                  <strong>{pilotHealth.operations.worker.unpublishedCount}</strong>
                  <small>{pilotHealth.operations.worker.failedCount} failed · oldest {pilotHealth.operations.worker.oldestUnpublishedAgeMinutes ?? "n/a"} min</small>
                </div>
              </div>
              <div className="ops-table-wrapper">
                <table className="ops-table">
                  <thead>
                    <tr>
                      <th>Cron task</th>
                      <th>Status</th>
                      <th>Last success</th>
                      <th>Backlog</th>
                      <th>Errors</th>
                      <th>Summary</th>
                    </tr>
                  </thead>
                  <tbody>{cronRows.length ? cronRows : <tr><td colSpan={6}>No cron health yet.</td></tr>}</tbody>
                </table>
              </div>
              {pilotHealth.operations.smoke.latest ? (
                <>
                  <div className="ops-note">
                    Signoff commit {pilotHealth.operations.smoke.latest.commitSha} · migration {pilotHealth.operations.smoke.latest.migrationVersion} · {pilotHealth.operations.smoke.latest.environmentLabel}
                  </div>
                  <div className="ops-note">
                    Attested by {pilotHealth.operations.smoke.latest.attestation.operatorName} · approved by {pilotHealth.operations.smoke.latest.attestation.approverName} · expected {pilotHealth.operations.smoke.latest.attestation.expectedLaunchMode} · observed {pilotHealth.operations.smoke.latest.attestation.observedLaunchMode ?? "n/a"}
                  </div>
                  <div className="ops-table-wrapper">
                    <table className="ops-table">
                      <thead>
                        <tr>
                          <th>Manual check</th>
                          <th>Status</th>
                          <th>Notes</th>
                          <th>Evidence</th>
                        </tr>
                      </thead>
                      <tbody>{manualCheckRows.length ? manualCheckRows : <tr><td colSpan={4}>No manual checks recorded.</td></tr>}</tbody>
                    </table>
                  </div>
                </>
              ) : null}
            </>
          ) : (
            <p className="muted">Release signoff is not available yet.</p>
          )}
        </div>

        <div className="ops-card ops-card--wide">
          <div className="ops-card__header">
            <h2>Cohort activation and drills</h2>
            <p className="muted">First-cohort gate state, required drill coverage, and recent invite batches.</p>
          </div>
          {pilotHealth ? (
            <>
              <div className={`ops-note ops-note--${pilotHealth.cohort.activationGate.allowed ? "healthy" : "alert"}`}>
                <strong>{pilotHealth.cohort.activationGate.allowed ? "Cohort activation allowed" : "Cohort activation blocked"}</strong>
                <div>
                  {pilotHealth.cohort.activationGate.allowed
                    ? `Batch limit ${pilotHealth.cohort.maxBatchInvites} · target cohort ${pilotHealth.cohort.currentTargetSize}`
                    : pilotHealth.cohort.activationGate.blockers.join(" ")}
                </div>
              </div>
              <div className="ops-kpi-grid">
                <div className="ops-kpi">
                  <span>Required drills</span>
                  <strong>{pilotHealth.cohort.activationGate.drillSummary.completed}/{pilotHealth.cohort.activationGate.drillSummary.totalRequired}</strong>
                  <small>{pilotHealth.cohort.activationGate.drillSummary.failed} failed · {pilotHealth.cohort.activationGate.drillSummary.missing.length} missing</small>
                </div>
                <div className="ops-kpi">
                  <span>Invite batch limit</span>
                  <strong>{pilotHealth.cohort.maxBatchInvites}</strong>
                  <small>Current cohort target {pilotHealth.cohort.currentTargetSize}</small>
                </div>
                <div className="ops-kpi">
                  <span>Recent invite batches</span>
                  <strong>{pilotHealth.cohort.recentBatches.length}</strong>
                  <small>{pilotHealth.cohort.recentBatches[0] ? `Latest ${new Date(pilotHealth.cohort.recentBatches[0].createdAt).toLocaleString()}` : "No invite batches yet"}</small>
                </div>
              </div>
              <div className="ops-table-wrapper">
                <table className="ops-table">
                  <thead>
                    <tr>
                      <th>Drill</th>
                      <th>Status</th>
                      <th>Operator</th>
                      <th>Recorded</th>
                      <th>Evidence</th>
                    </tr>
                  </thead>
                  <tbody>{drillRows.length ? drillRows : <tr><td colSpan={5}>No drill evidence recorded yet.</td></tr>}</tbody>
                </table>
              </div>
              <div className="ops-table-wrapper">
                <table className="ops-table">
                  <thead>
                    <tr>
                      <th>Batch</th>
                      <th>Source</th>
                      <th>Max uses</th>
                      <th>Redeemed</th>
                      <th>Created</th>
                    </tr>
                  </thead>
                  <tbody>{cohortBatchRows.length ? cohortBatchRows : <tr><td colSpan={5}>No invite batches recorded yet.</td></tr>}</tbody>
                </table>
              </div>
            </>
          ) : (
            <p className="muted">Cohort activation state is not available yet.</p>
          )}
        </div>

        <div className="ops-card ops-card--wide">
          <div className="ops-card__header">
            <h2>72-hour watch mode</h2>
            <p className="muted">Post-activation watch window and explicit freeze thresholds for the first cohort.</p>
          </div>
          {pilotHealth ? (
            <>
              <div className={`ops-note ops-note--${pilotHealth.watchMode.freezeRecommended ? "alert" : "healthy"}`}>
                <strong>{pilotHealth.watchMode.currentWindow.replaceAll("_", " ")}</strong>
                <div>
                  {pilotHealth.watchMode.freezeRecommended
                    ? "Freeze is recommended because at least one abort threshold is red."
                    : "No abort threshold is red right now."}
                </div>
              </div>
              <div className="ops-note">
                Owners: launch {pilotHealth.watchMode.ownerFields.launchOwner ?? "unassigned"} · moderation {pilotHealth.watchMode.ownerFields.moderationOwner ?? "unassigned"} · privacy {pilotHealth.watchMode.ownerFields.privacyOwner ?? "unassigned"}
              </div>
              {watchAbortCards.length ? <div className="ops-kpi-grid">{watchAbortCards}</div> : null}
            </>
          ) : (
            <p className="muted">Watch mode is not available yet.</p>
          )}
        </div>

        <div className="ops-card ops-card--wide">
          <div className="ops-card__header">
            <h2>Pilot KPIs</h2>
            <p className="muted">24h and 7d rollups for admissions, verification, reporting, and privacy demand.</p>
          </div>
          <div className="ops-table-wrapper">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>KPI</th>
                  <th>Last 24h</th>
                  <th>Last 7d</th>
                </tr>
              </thead>
              <tbody>
                {kpiRows.length
                  ? kpiRows.map((row) => (
                      <tr key={row.label}>
                        <td>{row.label}</td>
                        <td>{row.last24h}</td>
                        <td>{row.last7d}</td>
                      </tr>
                    ))
                  : <tr><td colSpan={3}>No KPI data yet.</td></tr>}
              </tbody>
            </table>
          </div>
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
                <small>{pilotHealth.moderation.urgentCases} urgent · median age {pilotHealth.moderation.medianOpenCaseAgeHours ?? "n/a"} h</small>
              </div>
              <div className="ops-kpi">
                <span>Reports escalated</span>
                <strong>{pilotHealth.moderation.reportsEscalated24h}</strong>
                <small>{pilotHealth.moderation.reportsEscalated7d} in last 7 days · {pilotHealth.moderation.slaBreaches} SLA breaches</small>
              </div>
              <div className="ops-kpi">
                <span>Concierge load</span>
                <strong>{pilotHealth.concierge.userMessages24h}</strong>
                <small>{pilotHealth.concierge.backlogThreads} backlog threads · avg {pilotHealth.concierge.averageLatencyMs24h ?? "n/a"} ms</small>
              </div>
              <div className="ops-kpi">
                <span>Trust modes needing humans</span>
                <strong>{pilotHealth.trustSummary.manualReviewOnly}</strong>
                <small>{pilotHealth.trustSummary.degraded} degraded · {pilotHealth.trustSummary.disabled} disabled</small>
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
            <h2>Launch control audit</h2>
            <p className="muted">Recent launch-control changes with the effective state that operators actually created.</p>
          </div>
          <div className="ops-table-wrapper">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Actor</th>
                  <th>Effective state</th>
                  <th>Raw mode</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>{launchChangeRows.length ? launchChangeRows : <tr><td colSpan={5}>No launch-control changes recorded yet.</td></tr>}</tbody>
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
  .ops-note--alert { border-color: #fca5a5; background: #fff1f2; color: #9f1239; }
  .ops-note--watch { border-color: #fcd34d; background: #fffbeb; color: #92400e; }
  .ops-note--healthy { border-color: #86efac; background: #f0fdf4; color: #166534; }
  .ops-table-wrapper { overflow-x: auto; }
  .ops-table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
  .ops-table th, .ops-table td { padding: 0.45rem 0.35rem; border-bottom: 1px solid #e5e7eb; text-align: left; }
  .ops-error { border: 1px solid #fecdd3; background: #fff1f2; color: #b91c1c; padding: 0.75rem 1rem; border-radius: 10px; }
`;
