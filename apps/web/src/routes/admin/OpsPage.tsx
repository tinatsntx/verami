import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import {
  ConciergeActionEditorCard,
  type ConciergeActionFormState,
} from '../../components/admin/ConciergeActionEditorCard';
import { ConciergeActionTimelineCard } from '../../components/admin/ConciergeActionTimelineCard';
import { ConciergeAssignmentCard } from '../../components/admin/ConciergeAssignmentCard';
import { ConciergeDraftCard } from '../../components/admin/ConciergeDraftCard';
import {
  IntroPacketEditorCard,
  type IntroPacketFormState,
} from '../../components/admin/IntroPacketEditorCard';
import { IntroPacketPreviewCard } from '../../components/admin/IntroPacketPreviewCard';
import { NudgeActionCard, type NudgeActionFormState } from '../../components/admin/NudgeActionCard';
import { ConciergeQueueList } from '../../components/admin/ConciergeQueueList';
import { MatchDossierCard } from '../../components/admin/MatchDossierCard';
import { MemberDossierCard } from '../../components/admin/MemberDossierCard';
import { getJSON, patchJSON, postJSON } from '../../api/http';
import {
  buildConciergeDraft,
  buildConciergeActionability,
  buildMatchFollowThroughSummary,
  buildMemberReliabilitySummary,
  conciergeQueueBucketLabels,
  conciergeActionTypeLabels,
  type AdminJourneyExperimentKey,
  type AdminConciergeWorkspace,
  type ConciergeActionRecord,
  type ConciergePromptFamily,
  type OperatorDraftProvenanceRecord,
  type ConciergeActionTargetType,
  type ConciergeActionType,
  type ConciergeQueueBucket,
  findLatestConciergeActionByType,
  findLatestTimelineEvent,
} from '../../lib/conciergeActionability';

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
  status: 'healthy' | 'watch' | 'alert' | 'insufficient_data';
  value: number | null;
  unit: 'percent';
  direction: 'below' | 'above';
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

type ChemistryRerankEvaluationBreakdownKey =
  | 'inactive'
  | 'eligible'
  | 'applied'
  | 'feature_disabled'
  | 'control'
  | 'not_available'
  | 'low_signal'
  | 'outside_window'
  | 'medium'
  | 'high'
  | 'not_surfaced'
  | 'none'
  | 'small';

type ChemistryRerankEvaluationBreakdown = {
  key: ChemistryRerankEvaluationBreakdownKey;
  count: number;
  percentage: number | null;
};

type ChemistryRerankEvaluation = {
  key: string;
  featureEnabled: boolean;
  experiment: {
    id: string;
    key: string;
    active: boolean;
    startAt: string | null;
    endAt: string | null;
    variants: string[];
  } | null;
  tuning: {
    topWindowSize: number;
    scoreDeltaWindow: number;
    staleAfterDays: number;
    minConfidenceForRerank: number;
    highConfidenceThreshold: number;
    smallBoostScoreThreshold: number;
    mediumBoostScoreThreshold: number;
    smallBoost: number;
    mediumBoost: number;
  };
  slateSummary: {
    totalSlates: number;
    totalCandidates: number;
    summarizedCandidates: number;
    missingCandidateSummaries: number;
    eligible: number;
    applied: number;
    suppressed: number;
    inactive: number;
    applicationRateWithinEligible: number | null;
    states: ChemistryRerankEvaluationBreakdown[];
    reasons: ChemistryRerankEvaluationBreakdown[];
    confidenceBuckets: ChemistryRerankEvaluationBreakdown[];
    boostBands: ChemistryRerankEvaluationBreakdown[];
  };
  variants: Array<{
    variant: string;
    assignments: number;
    exposures: number;
    outcomes: Array<{
      type: string;
      count: number;
    }>;
  }>;
};

type JourneyExperimentReadoutVariant = {
  variant: string;
  copyFamily: string | null;
  assignments: number;
  exposures: number;
  outcomes: Array<{
    type: string;
    count: number;
  }>;
};

type JourneyExperimentReadoutItem = {
  key: AdminJourneyExperimentKey;
  active: boolean;
  memberVisible: boolean;
  assignmentUnit: 'user';
  exposureEvent: string;
  exposureSurfaces: string[];
  outcomeTypes: string[];
  experiment: {
    id: string;
    key: AdminJourneyExperimentKey;
    active: boolean;
    startAt: string | null;
    endAt: string | null;
    variants: string[];
  } | null;
  variants: JourneyExperimentReadoutVariant[];
  latestExposure: {
    variant: string;
    surface: string;
    createdAt: string;
  } | null;
  latestOutcome: {
    variant: string;
    type: string;
    createdAt: string;
  } | null;
  totals: {
    assignments: number;
    exposures: number;
    outcomes: number;
  };
};

type JourneyExperimentReadout = {
  generatedAt: string;
  featureEnabled: boolean;
  totals: {
    experiments: number;
    active: number;
    assignments: number;
    exposures: number;
    outcomes: number;
  };
  items: JourneyExperimentReadoutItem[];
};

type TrustFeatureStatus = {
  key: string;
  label: string;
  mode: string;
  providerConfigured: boolean;
  providerName: string | null;
  memberClaim: string;
  health: 'healthy' | 'degraded' | 'disabled';
  disabledReason: string | null;
  lastHealthCheckAt: string;
};

type PilotHealthAlert = {
  key: string;
  title: string;
  status: 'healthy' | 'watch' | 'alert';
  value: number;
  threshold: number;
  summary: string;
};

type ReadinessStatus = 'green' | 'yellow' | 'red';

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
  mode: 'WAITLIST_ONLY' | 'INVITE_ONLY' | 'PUBLIC';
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
  status: 'healthy' | 'watch' | 'alert';
  lastSuccessAt: string | null;
  lastAttemptAt: string | null;
  backlogCount: number;
  errorCount: number;
  staleMinutes: number | null;
  summary: string;
};

type ReleaseManualCheck = {
  status: 'passed' | 'failed' | 'skipped' | 'not_run';
  notes: string | null;
  evidenceLinks: string[];
};

type ReleaseRecordSource = 'managed_runner' | 'admin_ui' | 'unknown';

type ReleaseAuthoritativeOutcome = 'pilot_go' | 'no_go/freeze' | 'awaiting_operator_dispatch';

type ReleaseEvidenceMetadata = {
  releaseSha: string;
  environmentLabel: string;
  expectedLaunchMode: string;
  workflowRunId: string | null;
  workflowRunUrl: string | null;
  operatorName: string | null;
  approverName: string | null;
  recordedAt: string;
  dryRun: boolean;
  source: ReleaseRecordSource;
};

type PilotDrillRecord = {
  drillKey: string;
  status: 'completed' | 'failed' | 'pending';
  environmentLabel: string;
  environmentTag: string;
  commitSha: string;
  operatorName: string;
  reviewerName: string;
  startedAt: string | null;
  completedAt: string | null;
  triggerMethod: string;
  observedState: string;
  actionTaken: string;
  recoveryConfirmed: string;
  evidenceLinks: string[];
  followUpNotes: string | null;
  recordedAt: string;
  releaseMetadata?: ReleaseEvidenceMetadata | null;
};

type ReleaseAttestationRecord = {
  operatorName: string;
  operatorRole: string | null;
  approverName: string;
  approverRole: string | null;
  commitSha: string;
  apiUrlUsed: string | null;
  webUrlUsed: string | null;
  startedAt: string;
  endedAt: string;
  correctUrlsConfirmed: boolean;
  correctLaunchModeConfirmed: boolean;
  goNoGoCriteriaAcknowledged: boolean;
  expectedLaunchMode: string;
  observedLaunchMode: string | null;
  notes: string | null;
  evidenceLinks: string[];
};

type ReleaseAttestationCaptureRecord = {
  schemaVersion: 'phase_2_7_attestation' | 'phase_2_9_attestation' | 'phase_2_10_attestation';
  environmentLabel: string;
  environmentTag: string;
  recordedAt: string;
  attestation: ReleaseAttestationRecord;
  manualChecks: Record<string, ReleaseManualCheck>;
  releaseMetadata?: ReleaseEvidenceMetadata | null;
};

type ReleaseHealthCaptureRecord = {
  schemaVersion:
    | 'phase_2_7_health_capture'
    | 'phase_2_9_health_capture'
    | 'phase_2_10_health_capture';
  environmentLabel: string;
  environmentTag: string;
  regionKey: string;
  capturedAt: string;
  freshnessWindowMinutes: number;
  backendHealth: {
    ok: boolean;
    service: string;
    readiness: boolean;
    commitSha: string | null;
    checkedAt: string;
  };
  protectedHealth: {
    readinessStatus: ReadinessStatus;
    readinessRecommendation: 'pilot_go' | 'pilot_go_with_restrictions' | 'no_go';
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
  pilotReadiness: {
    status: ReadinessStatus;
    recommendation: 'pilot_go' | 'pilot_go_with_restrictions' | 'no_go';
    reasons: string[];
    effectiveMode: string;
    effectiveLabel: string;
    workerStatus: string;
    cronStatus: string;
    workerBacklogCount: number;
    cronTaskCount: number;
    moderationOpenCases: number;
    reportsEscalated24h: number;
    privacyBacklogCount: number;
    watchWindow: string;
    freezeRecommended: boolean;
  };
  notes: string | null;
  releaseMetadata?: ReleaseEvidenceMetadata | null;
};

type ReleaseCohortEventRecord = {
  schemaVersion: 'phase_2_7_cohort_event' | 'phase_2_9_cohort_event' | 'phase_2_10_cohort_event';
  eventType: 'activation' | 'freeze';
  environmentLabel: string;
  regionKey: string;
  effectiveModeBefore: string;
  effectiveModeAfter: string;
  cohortSizeCap: number | null;
  confirmationToken: string;
  reason: string | null;
  linkedSignoffCommitSha: string | null;
  linkedSignoffRecordedAt: string | null;
  linkedHealthCaptureAt: string | null;
  recordedAt: string;
  releaseMetadata?: ReleaseEvidenceMetadata | null;
};

type ReleaseSignoffRecord = {
  schemaVersion: 'phase_2_6' | 'phase_2_7' | 'phase_2_8' | 'phase_2_9' | 'phase_2_10';
  reviewer: string;
  environmentLabel: string;
  environmentTag?: string | null;
  commitSha: string;
  apiUrl: string;
  webUrl: string;
  migrationVersion: string;
  attestation: ReleaseAttestationRecord;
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
    readinessRecommendation: 'pilot_go' | 'pilot_go_with_restrictions' | 'no_go';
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
    status: 'passed' | 'failed' | 'skipped' | 'not_run';
    output: string | null;
    required: boolean;
  }>;
  manualChecks: Record<string, ReleaseManualCheck>;
  requiredDrills: {
    totalRequired: number;
    completed: number;
    failed: number;
    missing: string[];
    stale?: string[];
    items: PilotDrillRecord[];
  };
  preflight: {
    executedAt: string;
    environmentTag: string;
    expectedLaunchMode: string;
    safeLiveTestingConfirmed: boolean;
    safeDatabaseConfirmed: boolean;
    requiredEnvironment: string[];
    warnings: string[];
    toolchain?: {
      requiredNode: string | null;
      requiredNpm: string | null;
      actualNode: string | null;
      actualNpm: string | null;
    };
    worktree?: {
      clean: boolean;
      dirtyPaths: string[];
      allowedDirtyPaths: string[];
      unauthorizedDirtyPaths: string[];
    };
    repoProof?: {
      command: string;
      artifactPath: string | null;
      commitSha: string | null;
      recordedAt: string | null;
      passed: boolean;
      commands: Array<{
        name: string;
        status: 'passed' | 'failed' | 'skipped' | 'not_run';
        output: string | null;
        required: boolean;
      }>;
    };
  };
  recommendation: 'pilot_go' | 'pilot_go_with_restrictions' | 'no_go';
  summary: string | null;
  liveEvidence?: {
    attestationSource: 'backend_capture' | 'file';
    attestationRecordedAt: string | null;
    healthCaptureRecordedAt: string | null;
    healthCaptureFreshUntil: string | null;
    healthCaptureActor: string | null;
    healthCaptureEnvironmentTag: string | null;
    drillSource: 'backend_capture' | 'file';
    requiredDrillMaxAgeHours: number;
    bundleJsonPath: string | null;
  } | null;
  managedRunner?: {
    runnerType: 'managed' | 'local';
    environmentName: string | null;
    workflowName: string | null;
    workflowRunId: string | null;
    workflowRunAttempt: string | null;
    workflowRunUrl: string | null;
  } | null;
  releaseMetadata?: ReleaseEvidenceMetadata | null;
  authoritativeOutcome?: ReleaseAuthoritativeOutcome;
  recordedAt: string;
};

type ReleaseLaunchPosture = {
  status: 'pilot_go' | 'no_go' | 'freeze' | 'stale' | 'unknown' | 'awaiting_operator_dispatch';
  reason: string | null;
  commitSha: string | null;
  environmentLabel: string | null;
  environmentTag: string | null;
  expectedLaunchMode: string | null;
  latestRecordedAt: string | null;
  eligibleForActivation: boolean;
  authoritativeOutcome: ReleaseAuthoritativeOutcome | null;
  dryRun: boolean;
  source: ReleaseRecordSource | null;
  workflowRunUrl: string | null;
};

type ReleaseEvidenceBundle = {
  generatedAt: string;
  latestSignoff: ReleaseSignoffRecord | null;
  latestAttestation: ReleaseAttestationCaptureRecord | null;
  latestHealthCapture: ReleaseHealthCaptureRecord | null;
  drillSummary: {
    totalRequired: number;
    completed: number;
    failed: number;
    missing: string[];
    stale: string[];
    items: PilotDrillRecord[];
  };
  latestActivation: ReleaseCohortEventRecord | null;
  latestFreeze: ReleaseCohortEventRecord | null;
  launchPosture: ReleaseLaunchPosture;
  activationGate: {
    allowed: boolean;
    blockers: string[];
    staleAfterHours: number;
    healthFreshnessMinutes: number;
    requiredDrillMaxAgeHours: number;
    latestSignoff: ReleaseSignoffRecord | null;
    latestHealthCapture: ReleaseHealthCaptureRecord | null;
    drillSummary: {
      totalRequired: number;
      completed: number;
      failed: number;
      missing: string[];
      stale: string[];
      items: PilotDrillRecord[];
    };
  };
  decisionSummaryMarkdown: string;
  blockerLedger: string[];
};

type PilotHealthSnapshot = {
  generatedAt: string;
  readiness: {
    status: ReadinessStatus;
    recommendation: 'pilot_go' | 'pilot_go_with_restrictions' | 'no_go';
    reasons: string[];
  };
  region: {
    regionKey: string;
    name: string;
    mode: 'WAITLIST_ONLY' | 'INVITE_ONLY' | 'PUBLIC';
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
      healthFreshnessMinutes?: number;
      requiredDrillMaxAgeHours?: number;
      latestSignoff: ReleaseSignoffRecord | null;
      latestHealthCapture?: ReleaseHealthCaptureRecord | null;
      drillSummary: {
        totalRequired: number;
        completed: number;
        failed: number;
        missing: string[];
        stale?: string[];
        items: PilotDrillRecord[];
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
      status: 'healthy' | 'watch' | 'alert';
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
      status: 'healthy' | 'watch' | 'alert';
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
    currentWindow: 'pre_activation' | 'day_0' | 'hour_24_to_72' | 'post_72h';
    freezeRecommended: boolean;
    ownerFields: {
      launchOwner: string | null;
      moderationOwner: string | null;
      privacyOwner: string | null;
    };
    abortThresholds: Array<{
      key: string;
      title: string;
      status: 'healthy' | 'watch' | 'alert';
      value: number;
      threshold: number;
      summary: string;
    }>;
  };
  alerts: PilotHealthAlert[];
};

type LoadState = 'idle' | 'loading' | 'error';

async function fetchJson<T>(path: string): Promise<T> {
  return getJSON<T>(path);
}

function buildConciergeWorkspacePath(memberId: string | null, matchId: string | null): string {
  const params = new URLSearchParams();
  if (memberId) {
    params.set('memberId', memberId);
  }
  if (matchId) {
    params.set('matchId', matchId);
  }
  const query = params.toString();
  return `/api/admin/concierge/workspace${query ? `?${query}` : ''}`;
}

function buildPartialDataWarning(failedPanels: string[]): string | null {
  if (!failedPanels.length) {
    return null;
  }
  const failedSummary =
    failedPanels.length === 1 ? failedPanels[0] : `${failedPanels.length} dashboard sources`;
  return `Partial data: ${failedSummary} could not be refreshed. Showing successful and previously loaded panels.`;
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  return postJSON<T>(path, body);
}

async function patchJson<T>(path: string, body: unknown): Promise<T> {
  return patchJSON<T>(path, body);
}

function isoToLocalInput(value: string | null): string {
  if (!value) {
    return '';
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  const hours = String(parsed.getHours()).padStart(2, '0');
  const minutes = String(parsed.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function localInputToIso(value: string): string {
  return value ? new Date(value).toISOString() : new Date().toISOString();
}

function readinessTone(status: ReadinessStatus): 'healthy' | 'watch' | 'alert' {
  if (status === 'green') return 'healthy';
  if (status === 'yellow') return 'watch';
  return 'alert';
}

function formatPercent(value: number | null): string {
  return value == null ? 'n/a' : `${value.toFixed(2)}%`;
}

function formatStatusLabel(value: string | null | undefined): string {
  return value ? value.replaceAll('_', ' ') : 'unknown';
}

function formatJourneyExperimentKeyLabel(value: AdminJourneyExperimentKey): string {
  if (value === 'concierge_queue_strategy_v1') {
    return 'Concierge queue strategy';
  }
  if (value === 'warm_intro_guidance_v1') {
    return 'Warm intro guidance';
  }
  if (value === 'conversation_reengagement_v1') {
    return 'Conversation re-engagement';
  }
  if (value === 'chemistry_rerank_v1') {
    return 'Chemistry rerank';
  }
  return 'Proposal assist';
}

function formatJourneyExperimentVariantName(variant: string, copyFamily: string | null): string {
  const variantLabel = variant
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
  const copyFamilyLabel =
    copyFamily && copyFamily !== variant
      ? copyFamily.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
      : null;
  return copyFamilyLabel ? `${variantLabel} (${copyFamilyLabel})` : variantLabel;
}

function formatJourneyExperimentVariantLabel(
  experiment: NonNullable<AdminConciergeWorkspace['experiments']['queueStrategy']>,
): string {
  return formatJourneyExperimentVariantName(experiment.variant, experiment.copyFamily);
}

function formatJourneyExperimentOutcomeLabel(value: string | null): string {
  return value ? value.replaceAll('.', ' · ').replaceAll('_', ' ') : 'No outcome yet';
}

function formatJourneyExperimentSurfaceLabel(value: string | null): string {
  return value ? value.replaceAll('_', ' ') : 'No exposure yet';
}

function formatJourneyReadoutLatestSignal(item: JourneyExperimentReadoutItem): string {
  if (item.latestOutcome) {
    return `Outcome ${formatJourneyExperimentOutcomeLabel(item.latestOutcome.type)} · ${formatStatusLabel(
      item.latestOutcome.variant,
    )}`;
  }
  if (item.latestExposure) {
    return `Exposure ${formatJourneyExperimentSurfaceLabel(
      item.latestExposure.surface,
    )} · ${formatStatusLabel(item.latestExposure.variant)}`;
  }
  return 'No exposure or outcome yet';
}

function formatChemistryReasonLabel(
  value: ChemistryRerankEvaluation['slateSummary']['reasons'][number]['key'],
): string {
  if (value === 'applied') {
    return 'Bounded assist applied';
  }
  if (value === 'control') {
    return 'Control held baseline order';
  }
  if (value === 'outside_window') {
    return 'Outside bounded rerank window';
  }
  if (value === 'low_signal') {
    return 'Low signal';
  }
  if (value === 'feature_disabled') {
    return 'Feature flag disabled';
  }
  if (value === 'not_available') {
    return 'No usable chemistry signal';
  }
  return formatStatusLabel(value);
}

function formatChemistryOutcomeLabel(value: string): string {
  if (value === 'chemistry_rerank.applied') {
    return 'Applied';
  }
  if (value === 'chemistry_rerank.match_opened') {
    return 'Match opened';
  }
  if (value === 'chemistry_rerank.chat_started') {
    return 'Chat started';
  }
  if (value === 'chemistry_rerank.plan_ready') {
    return 'Plan ready';
  }
  if (value === 'chemistry_rerank.plan_confirmed') {
    return 'Plan confirmed';
  }
  if (value === 'chemistry_rerank.follow_through_positive') {
    return 'Positive follow-through';
  }
  return formatStatusLabel(value.replaceAll('.', ' '));
}

function releasePostureTone(
  status: ReleaseLaunchPosture['status'] | null | undefined,
): 'healthy' | 'watch' | 'alert' {
  if (status === 'pilot_go') {
    return 'healthy';
  }
  if (status === 'awaiting_operator_dispatch' || status === 'stale') {
    return 'watch';
  }
  return 'alert';
}

function downloadBlob(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

const releaseManualCheckLabels: Record<string, string> = {
  memberLoginLaunchGate: 'Member login + launch gate',
  inviteWaitlistPath: 'Invite and waitlist path',
  verificationStatusSurface: 'Verification status surface',
  privacyExport: 'Privacy export surface',
  privacyDeletion: 'Privacy deletion surface',
  reportToModerationCase: 'Report -> moderation case',
  adminOpsVisibility: 'Admin ops visibility',
  workerCronHealthVisibility: 'Worker / cron visibility',
  launchModeAuditTrail: 'Launch mode audit trail',
};

const drillLabels: Record<string, string> = {
  verification_vendor_outage: 'Verification vendor outage',
  report_spike: 'Report spike',
  waitlist_only_mode: 'Waitlist-only mode',
  worker_cron_stopped: 'Worker / cron stopped',
  mistaken_invite_flood: 'Mistaken invite flood',
  purge_backlog: 'Purge backlog',
};

const manualCheckKeys = Object.keys(releaseManualCheckLabels);
const drillKeys = Object.keys(drillLabels);

function buildEmptyConciergeActionForm(
  targetType: ConciergeActionTargetType,
): ConciergeActionFormState {
  return {
    actionType: targetType === 'member' ? 'member_follow_up' : 'match_plan_support',
    status: 'needs_action',
    summary: '',
    body: '',
    reasonTagsCsv: '',
    draftText: '',
    assignedTo: '',
  };
}

function hydrateConciergeActionForm(
  targetType: ConciergeActionTargetType,
  action:
    | AdminConciergeWorkspace['actions']['member']['activeAction']
    | AdminConciergeWorkspace['actions']['member']['latestAction']
    | null,
  fallbackSummary: string | null,
): ConciergeActionFormState {
  if (!action) {
    const empty = buildEmptyConciergeActionForm(targetType);
    return {
      ...empty,
      summary: fallbackSummary ?? '',
    };
  }

  return {
    actionType: action.actionType as ConciergeActionType,
    status: action.status,
    summary: action.summary,
    body: action.body ?? '',
    reasonTagsCsv: action.reasonTags.join(', '),
    draftText: action.draftText ?? '',
    assignedTo: action.assignedTo ?? '',
  };
}

function parseReasonTagsCsv(value: string): string[] {
  return Array.from(
    new Set(
      value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ).slice(0, 8);
}

function parseWarmIntroBullets(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 3);
}

function joinWarmIntroBullets(items: string[] | null | undefined): string {
  return (items ?? []).join('\n');
}

function buildEmptyIntroPacketForm(): IntroPacketFormState {
  return {
    workflowStatus: 'draft',
    audience: 'both',
    summary: '',
    headline: '',
    whyThisCouldWorkText: '',
    conversationStarter: '',
    goodNextStep: '',
    safetyNote: '',
    internalNote: '',
    assignedTo: '',
    reasonTagsCsv: '',
  };
}

function hydrateIntroPacketForm(
  action: ConciergeActionRecord | null,
  fallbackSummary: string | null,
  assignedTo: string | null,
): IntroPacketFormState {
  if (!action?.warmIntro) {
    return {
      ...buildEmptyIntroPacketForm(),
      summary: fallbackSummary ?? '',
      assignedTo: assignedTo ?? '',
    };
  }

  return {
    workflowStatus: action.warmIntro.status,
    audience: action.warmIntro.audience,
    summary: action.summary,
    headline: action.warmIntro.headline,
    whyThisCouldWorkText: joinWarmIntroBullets(action.warmIntro.whyThisCouldWork),
    conversationStarter: action.warmIntro.conversationStarter,
    goodNextStep: action.warmIntro.goodNextStep,
    safetyNote: action.warmIntro.safetyNote ?? '',
    internalNote: action.body ?? '',
    assignedTo: action.assignedTo ?? assignedTo ?? '',
    reasonTagsCsv: action.reasonTags.join(', '),
  };
}

function buildEmptyNudgeActionForm(promptFamily: ConciergePromptFamily): NudgeActionFormState {
  return {
    workflowStatus: 'drafted',
    promptFamily,
    overrideReason: 'other',
    summary: '',
    draftText: '',
    internalNote: '',
    assignedTo: '',
    reasonTagsCsv: '',
  };
}

function hydrateNudgeActionForm(
  action: ConciergeActionRecord | null,
  promptFamily: ConciergePromptFamily,
  fallbackSummary: string | null,
  assignedTo: string | null,
): NudgeActionFormState {
  if (!action?.guidedNudge) {
    return {
      ...buildEmptyNudgeActionForm(promptFamily),
      summary: fallbackSummary ?? '',
      assignedTo: assignedTo ?? '',
    };
  }

  return {
    workflowStatus: action.guidedNudge.status,
    promptFamily:
      action.draftProvenance?.chosenPromptFamily ??
      action.draftProvenance?.suggestedPromptFamily ??
      promptFamily,
    overrideReason: action.draftProvenance?.overrideReason ?? 'other',
    summary: action.summary,
    draftText: action.guidedNudge.draftText ?? action.draftText ?? '',
    internalNote: action.body ?? '',
    assignedTo: action.assignedTo ?? assignedTo ?? '',
    reasonTagsCsv: action.reasonTags.join(', '),
  };
}

function buildDraftProvenance(
  actionability: ReturnType<typeof buildConciergeActionability>,
  chosenPromptFamily: ConciergePromptFamily,
  overrideReason: NudgeActionFormState['overrideReason'],
): OperatorDraftProvenanceRecord {
  const suggestedPromptFamily = actionability?.suggestedPromptFamily ?? null;
  const followedSuggestedFamily = suggestedPromptFamily
    ? chosenPromptFamily === suggestedPromptFamily
    : null;

  return {
    suggestedPromptFamily,
    suggestedDraftPosture: actionability?.operatorDraftPosture ?? null,
    chosenPromptFamily,
    followedSuggestedFamily,
    overrideReason: followedSuggestedFamily === false ? overrideReason || 'other' : null,
  };
}

function deriveWarmIntroActionStatus(
  workflowStatus: IntroPacketFormState['workflowStatus'],
): ConciergeActionFormState['status'] {
  if (workflowStatus === 'ready') {
    return 'waiting_on_member';
  }
  if (workflowStatus === 'archived' || workflowStatus === 'superseded') {
    return 'resolved';
  }
  return 'needs_action';
}

function deriveGuidedNudgeActionStatus(
  workflowStatus: NudgeActionFormState['workflowStatus'],
): ConciergeActionFormState['status'] {
  if (workflowStatus === 'sent_via_existing_channel') {
    return 'waiting_on_member';
  }
  if (workflowStatus === 'dismissed') {
    return 'resolved';
  }
  return 'needs_action';
}

function defaultManualCheckSelections() {
  return manualCheckKeys.reduce<Record<string, boolean>>((acc, key) => {
    acc[key] = false;
    return acc;
  }, {});
}

export function OpsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [stakes, setStakes] = useState<StakeItem[]>([]);
  const [memberships, setMemberships] = useState<MembershipItem[]>([]);
  const [identity, setIdentity] = useState<IdentityItem[]>([]);
  const [matchOps, setMatchOps] = useState<MatchOpsMetrics | null>(null);
  const [rankingRollout, setRankingRollout] = useState<MatchRankingRollout | null>(null);
  const [chemistryEvaluation, setChemistryEvaluation] = useState<ChemistryRerankEvaluation | null>(
    null,
  );
  const [journeyExperimentReadout, setJourneyExperimentReadout] =
    useState<JourneyExperimentReadout | null>(null);
  const [pilotHealth, setPilotHealth] = useState<PilotHealthSnapshot | null>(null);
  const [releaseEvidence, setReleaseEvidence] = useState<ReleaseEvidenceBundle | null>(null);
  const [conciergeWorkspace, setConciergeWorkspace] = useState<AdminConciergeWorkspace | null>(
    null,
  );
  const [identityFilter, setIdentityFilter] = useState<'unverified' | 'pending' | 'rejected'>(
    'pending',
  );
  const [state, setState] = useState<LoadState>('idle');
  const [error, setError] = useState<string | null>(null);
  const [partialDataWarning, setPartialDataWarning] = useState<string | null>(null);
  const [conciergeLoadState, setConciergeLoadState] = useState<LoadState>('idle');
  const [conciergeLoadWarning, setConciergeLoadWarning] = useState<string | null>(null);
  const [actionState, setActionState] = useState<'idle' | 'working' | 'error' | 'success'>('idle');
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [conciergeQueueBucket, setConciergeQueueBucket] =
    useState<ConciergeQueueBucket>('plan_assist_ready');
  const [conciergeTargetType, setConciergeTargetType] =
    useState<ConciergeActionTargetType>('match');
  const [conciergeDraftMode, setConciergeDraftMode] = useState<'current' | 'new'>('current');
  const [conciergeActionState, setConciergeActionState] = useState<
    'idle' | 'working' | 'error' | 'success'
  >('idle');
  const [conciergeActionMessage, setConciergeActionMessage] = useState<string | null>(null);
  const [conciergeActionForm, setConciergeActionForm] = useState<ConciergeActionFormState>(
    buildEmptyConciergeActionForm('match'),
  );
  const [introPacketForm, setIntroPacketForm] = useState<IntroPacketFormState>(
    buildEmptyIntroPacketForm(),
  );
  const [nudgeActionForm, setNudgeActionForm] = useState<NudgeActionFormState>(
    buildEmptyNudgeActionForm('warm_intro'),
  );
  const [attestationForm, setAttestationForm] = useState({
    environmentLabel: 'staging',
    environmentTag: 'staging-live',
    operatorName: '',
    operatorRole: '',
    approverName: '',
    approverRole: '',
    commitSha: '',
    apiUrlUsed: '',
    webUrlUsed: '',
    startedAt: '',
    endedAt: '',
    expectedLaunchMode: 'invite_only_small_cohort',
    observedLaunchMode: '',
    notes: '',
    evidenceLinksCsv: '',
    correctUrlsConfirmed: false,
    correctLaunchModeConfirmed: false,
    goNoGoCriteriaAcknowledged: false,
    manualChecks: defaultManualCheckSelections(),
  });
  const [healthCaptureNotes, setHealthCaptureNotes] = useState('');
  const [drillForm, setDrillForm] = useState({
    drillKey: drillKeys[0] ?? 'verification_vendor_outage',
    status: 'completed' as 'completed' | 'failed' | 'pending',
    environmentLabel: 'staging',
    environmentTag: 'staging-live',
    commitSha: '',
    operatorName: '',
    reviewerName: '',
    startedAt: '',
    completedAt: '',
    triggerMethod: '',
    observedState: '',
    actionTaken: '',
    recoveryConfirmed: '',
    evidenceLinksCsv: '',
    followUpNotes: '',
  });
  const [activationReason, setActivationReason] = useState('');
  const [activationConfirmation, setActivationConfirmation] = useState('');
  const [freezeReason, setFreezeReason] = useState('');
  const [freezeConfirmation, setFreezeConfirmation] = useState('');
  const [freezeTargetMode, setFreezeTargetMode] = useState<'waitlist_only' | 'pilot_paused'>(
    'waitlist_only',
  );
  const selectedMemberId = searchParams.get('memberId');
  const selectedMatchId = searchParams.get('matchId');

  const setConciergeSelection = (next: { memberId?: string | null; matchId?: string | null }) => {
    const params = new URLSearchParams(searchParams);
    if ('memberId' in next) {
      if (next.memberId) {
        params.set('memberId', next.memberId);
      } else {
        params.delete('memberId');
      }
    }
    if ('matchId' in next) {
      if (next.matchId) {
        params.set('matchId', next.matchId);
      } else {
        params.delete('matchId');
      }
    }
    setSearchParams(params, { replace: true });
  };

  const loadAdminPanels = useCallback(async () => {
    setState('loading');
    setError(null);
    setPartialDataWarning(null);
    try {
      const [
        stakesResp,
        membershipResp,
        identityResp,
        matchOpsResp,
        rolloutResp,
        chemistryEvaluationResp,
        journeyExperimentReadoutResp,
        pilotHealthResp,
        releaseEvidenceResp,
      ] = await Promise.allSettled([
        fetchJson<{ items: StakeItem[] }>('/api/admin/stakes/active'),
        fetchJson<{ items: MembershipItem[] }>('/api/admin/memberships/past-due'),
        fetchJson<{ items: IdentityItem[] }>(`/api/admin/identity?state=${identityFilter}`),
        fetchJson<{ ok: true; metrics: MatchOpsMetrics }>('/api/admin/match-ops/metrics?limit=7'),
        fetchJson<{ ok: true } & MatchRankingRollout>(
          '/api/admin/experiments/match-ranking/rollout',
        ),
        fetchJson<{ ok: true; item: ChemistryRerankEvaluation }>(
          '/api/admin/experiments/chemistry-rerank/evaluation',
        ),
        fetchJson<{ ok: true; item: JourneyExperimentReadout }>(
          '/api/admin/experiments/journey/readout',
        ),
        fetchJson<{ item: PilotHealthSnapshot }>('/api/admin/pilot/health'),
        fetchJson<{ item: ReleaseEvidenceBundle }>('/api/admin/release/evidence'),
      ]);
      const failedPanels: string[] = [];
      const applyResult = <T,>(
        result: PromiseSettledResult<T>,
        label: string,
        apply: (value: T) => void,
      ) => {
        if (result.status === 'fulfilled') {
          apply(result.value);
        } else {
          failedPanels.push(label);
        }
      };

      applyResult(stakesResp, 'Active stakes', (response) => setStakes(response.items));
      applyResult(membershipResp, 'Past-due memberships', (response) =>
        setMemberships(response.items),
      );
      applyResult(identityResp, 'Identity queue', (response) => setIdentity(response.items));
      applyResult(matchOpsResp, 'Match operations', (response) => setMatchOps(response.metrics));
      applyResult(rolloutResp, 'Ranking rollout', setRankingRollout);
      applyResult(chemistryEvaluationResp, 'Chemistry evaluation', (response) =>
        setChemistryEvaluation(response.item),
      );
      applyResult(journeyExperimentReadoutResp, 'Journey experiments', (response) =>
        setJourneyExperimentReadout(response.item),
      );
      applyResult(pilotHealthResp, 'Pilot health', (response) => setPilotHealth(response.item));
      applyResult(releaseEvidenceResp, 'Release evidence', (response) =>
        setReleaseEvidence(response.item),
      );

      if (failedPanels.length === 9) {
        setError('Dashboard data could not be refreshed. Previously loaded panels remain available.');
        setState('error');
      } else {
        setPartialDataWarning(buildPartialDataWarning(failedPanels));
        setState('idle');
      }
    } catch (err) {
      console.error(err);
      setError((err as Error).message);
      setState('error');
    }
  }, [identityFilter]);

  const loadConciergeWorkspace = useCallback(async () => {
    setConciergeLoadState('loading');
    setConciergeLoadWarning(null);
    try {
      const response = await fetchJson<{ ok: true; workspace: AdminConciergeWorkspace }>(
        buildConciergeWorkspacePath(selectedMemberId, selectedMatchId),
      );
      setConciergeWorkspace(response.workspace);
      setConciergeLoadState('idle');
    } catch (err) {
      console.error(err);
      setConciergeLoadWarning(
        'Concierge workspace could not be refreshed. The last successful workspace remains available.',
      );
      setConciergeLoadState('error');
    }
  }, [selectedMatchId, selectedMemberId]);

  useEffect(() => {
    void loadAdminPanels();
  }, [loadAdminPanels]);

  useEffect(() => {
    void loadConciergeWorkspace();
  }, [loadConciergeWorkspace]);

  useEffect(() => {
    if (!pilotHealth) {
      return;
    }

    const latestAttestation = releaseEvidence?.latestAttestation;
    const latestSignoff = releaseEvidence?.latestSignoff;
    const expectedLaunchMode =
      latestAttestation?.attestation.expectedLaunchMode ??
      latestSignoff?.attestation.expectedLaunchMode ??
      pilotHealth.launch.effectiveMode;
    const observedLaunchMode =
      latestAttestation?.attestation.observedLaunchMode ??
      latestSignoff?.attestation.observedLaunchMode ??
      pilotHealth.region.effectiveMode;
    const manualChecksSource = latestAttestation?.manualChecks ?? latestSignoff?.manualChecks ?? {};

    setAttestationForm((current) => ({
      ...current,
      environmentLabel:
        latestAttestation?.environmentLabel ??
        latestSignoff?.environmentLabel ??
        current.environmentLabel,
      environmentTag:
        latestAttestation?.environmentTag ??
        latestSignoff?.environmentTag ??
        current.environmentTag,
      operatorName: latestAttestation?.attestation.operatorName ?? current.operatorName,
      operatorRole: latestAttestation?.attestation.operatorRole ?? current.operatorRole,
      approverName: latestAttestation?.attestation.approverName ?? current.approverName,
      approverRole: latestAttestation?.attestation.approverRole ?? current.approverRole,
      commitSha:
        latestAttestation?.attestation.commitSha ?? latestSignoff?.commitSha ?? current.commitSha,
      apiUrlUsed:
        latestAttestation?.attestation.apiUrlUsed ?? latestSignoff?.apiUrl ?? current.apiUrlUsed,
      webUrlUsed:
        latestAttestation?.attestation.webUrlUsed ?? latestSignoff?.webUrl ?? current.webUrlUsed,
      startedAt: latestAttestation
        ? isoToLocalInput(latestAttestation.attestation.startedAt)
        : current.startedAt,
      endedAt: latestAttestation
        ? isoToLocalInput(latestAttestation.attestation.endedAt)
        : current.endedAt,
      expectedLaunchMode,
      observedLaunchMode: observedLaunchMode ?? '',
      notes: latestAttestation?.attestation.notes ?? current.notes,
      evidenceLinksCsv:
        latestAttestation?.attestation.evidenceLinks.join(', ') ?? current.evidenceLinksCsv,
      correctUrlsConfirmed:
        latestAttestation?.attestation.correctUrlsConfirmed ?? current.correctUrlsConfirmed,
      correctLaunchModeConfirmed:
        latestAttestation?.attestation.correctLaunchModeConfirmed ??
        current.correctLaunchModeConfirmed,
      goNoGoCriteriaAcknowledged:
        latestAttestation?.attestation.goNoGoCriteriaAcknowledged ??
        current.goNoGoCriteriaAcknowledged,
      manualChecks: manualCheckKeys.reduce<Record<string, boolean>>((acc, key) => {
        acc[key] = manualChecksSource[key]?.status === 'passed';
        return acc;
      }, defaultManualCheckSelections()),
    }));

    setDrillForm((current) => ({
      ...current,
      environmentLabel:
        latestAttestation?.environmentLabel ??
        latestSignoff?.environmentLabel ??
        current.environmentLabel,
      environmentTag:
        latestAttestation?.environmentTag ??
        latestSignoff?.environmentTag ??
        current.environmentTag,
      commitSha:
        latestAttestation?.attestation.commitSha ?? latestSignoff?.commitSha ?? current.commitSha,
      operatorName: latestAttestation?.attestation.operatorName ?? current.operatorName,
      reviewerName: latestAttestation?.attestation.approverName ?? current.reviewerName,
    }));
  }, [pilotHealth, releaseEvidence]);

  const stakesRows = useMemo(
    () =>
      stakes.map((s) => (
        <tr key={s.id}>
          <td>{s.email ?? s.userId}</td>
          <td>{s.dateId ?? '—'}</td>
          <td>${(s.amountCents / 100).toFixed(2)}</td>
          <td>{s.status}</td>
          <td>{s.paypalAuthorizationId ?? '—'}</td>
          <td>{s.authExpiresAt ? new Date(s.authExpiresAt).toLocaleString() : '—'}</td>
        </tr>
      )),
    [stakes],
  );

  const membershipRows = useMemo(
    () =>
      memberships.map((m) => (
        <tr key={m.id}>
          <td>{m.email ?? '(no email)'}</td>
          <td>{m.planStatus}</td>
          <td>{m.paypalSubscriptionId ?? '—'}</td>
          <td>{new Date(m.updatedAt).toLocaleString()}</td>
        </tr>
      )),
    [memberships],
  );

  const identityRows = useMemo(
    () =>
      identity.map((u) => (
        <tr key={u.id}>
          <td>{u.email ?? '(no email)'}</td>
          <td>{u.phoneVerified ? 'Verified' : 'Unverified'}</td>
          <td>{u.selfieStatus}</td>
          <td>{u.selfieReviewReason ?? '—'}</td>
          <td>{u.selfieUploadedAt ? new Date(u.selfieUploadedAt).toLocaleString() : '—'}</td>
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
          <td>{item.successfulDatesPer100VerifiedActiveUsers?.toFixed(2) ?? 'n/a'}</td>
        </tr>
      )),
    [matchOps],
  );

  const latestMatchOps = matchOps?.latest ?? null;
  const matchOpsAlerts = useMemo(() => matchOps?.alerts ?? [], [matchOps]);
  const rolloutAllocationRows = useMemo(
    () =>
      (rankingRollout?.experiment?.allocation ?? []).map((entry) => {
        const exposures =
          rankingRollout?.exposures.find((item) => item.variant === entry.variant)?.count ?? 0;
        const successfulDates =
          rankingRollout?.outcomes.find(
            (item) => item.variant === entry.variant && item.type === 'successful_date',
          )?.count ?? 0;
        return (
          <tr key={entry.variant}>
            <td>{entry.variant}</td>
            <td>{entry.baseVariant}</td>
            <td>{entry.rcfaRankingEnabled ? 'RCFA on' : 'RCFA off'}</td>
            <td>{entry.weight}</td>
            <td>{exposures}</td>
            <td>{successfulDates}</td>
          </tr>
        );
      }),
    [rankingRollout],
  );

  const journeyExperimentRows = useMemo(
    () =>
      (journeyExperimentReadout?.items ?? []).map((item) => (
        <tr key={item.key}>
          <td>
            {formatJourneyExperimentKeyLabel(item.key)}
            <br />
            <small>{item.memberVisible ? 'Member-surface copy' : 'Operator-only treatment'}</small>
          </td>
          <td>
            {item.active ? 'Active' : 'Inactive'}
            <br />
            <small>{item.experiment ? 'configured' : 'not configured'}</small>
          </td>
          <td>
            {item.variants
              .map((variant) =>
                formatJourneyExperimentVariantName(variant.variant, variant.copyFamily),
              )
              .join(' · ')}
          </td>
          <td>{item.totals.assignments}</td>
          <td>{item.totals.exposures}</td>
          <td>{item.totals.outcomes}</td>
          <td>{formatJourneyReadoutLatestSignal(item)}</td>
        </tr>
      )),
    [journeyExperimentReadout],
  );

  const chemistryVariantRows = useMemo(
    () =>
      (chemistryEvaluation?.variants ?? []).map((variant) => {
        const readOutcome = (type: string) =>
          variant.outcomes.find((item) => item.type === type)?.count ?? 0;

        return (
          <tr key={variant.variant}>
            <td>{variant.variant}</td>
            <td>{variant.assignments}</td>
            <td>{variant.exposures}</td>
            <td>{readOutcome('chemistry_rerank.applied')}</td>
            <td>{readOutcome('chemistry_rerank.match_opened')}</td>
            <td>{readOutcome('chemistry_rerank.chat_started')}</td>
            <td>{readOutcome('chemistry_rerank.plan_ready')}</td>
            <td>{readOutcome('chemistry_rerank.plan_confirmed')}</td>
            <td>{readOutcome('chemistry_rerank.follow_through_positive')}</td>
          </tr>
        );
      }),
    [chemistryEvaluation],
  );

  const chemistryReasonRows = useMemo(
    () =>
      (chemistryEvaluation?.slateSummary.reasons ?? []).map((entry) => (
        <tr key={entry.key}>
          <td>{formatChemistryReasonLabel(entry.key)}</td>
          <td>{entry.count}</td>
          <td>{formatPercent(entry.percentage)}</td>
        </tr>
      )),
    [chemistryEvaluation],
  );

  const chemistryConfidenceRows = useMemo(
    () =>
      (chemistryEvaluation?.slateSummary.confidenceBuckets ?? []).map((entry) => (
        <tr key={entry.key}>
          <td>{formatStatusLabel(entry.key)}</td>
          <td>{entry.count}</td>
          <td>{formatPercent(entry.percentage)}</td>
        </tr>
      )),
    [chemistryEvaluation],
  );

  const chemistryBoostRows = useMemo(
    () =>
      (chemistryEvaluation?.slateSummary.boostBands ?? []).map((entry) => (
        <tr key={entry.key}>
          <td>{formatStatusLabel(entry.key)}</td>
          <td>{entry.count}</td>
          <td>{formatPercent(entry.percentage)}</td>
        </tr>
      )),
    [chemistryEvaluation],
  );

  const matchOpsAlertCards = useMemo(
    () =>
      matchOpsAlerts.map((alert) => (
        <div key={alert.key} className={`ops-kpi ops-kpi--${alert.status}`}>
          <span>{alert.title}</span>
          <strong>{alert.value == null ? 'n/a' : `${alert.value.toFixed(2)}%`}</strong>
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
          <td>{change.effectiveLabel ?? change.effectiveMode ?? 'n/a'}</td>
          <td>{change.rawMode ?? 'n/a'}</td>
          <td>{change.notes ?? '—'}</td>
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
          <td>{task.lastSuccessAt ? new Date(task.lastSuccessAt).toLocaleString() : '—'}</td>
          <td>{task.backlogCount}</td>
          <td>{task.errorCount}</td>
          <td>{task.summary}</td>
        </tr>
      )),
    [pilotHealth],
  );

  const manualCheckRows = useMemo(() => {
    const latest =
      releaseEvidence?.latestAttestation ??
      releaseEvidence?.latestSignoff ??
      pilotHealth?.operations.smoke.latest;
    if (!latest) {
      return [];
    }

    const manualChecks = 'manualChecks' in latest ? latest.manualChecks : {};

    return Object.entries(manualChecks).map(([key, value]) => (
      <tr key={key}>
        <td>{releaseManualCheckLabels[key] ?? key}</td>
        <td>{value.status}</td>
        <td>{value.notes ?? '—'}</td>
        <td>{value.evidenceLinks.length ? value.evidenceLinks.join(', ') : '—'}</td>
      </tr>
    ));
  }, [pilotHealth, releaseEvidence]);

  const drillRows = useMemo(
    () =>
      (
        (releaseEvidence?.drillSummary.items ??
          pilotHealth?.cohort.activationGate.drillSummary.items) ||
        []
      ).map((item) => (
        <tr key={item.drillKey}>
          <td>{drillLabels[item.drillKey] ?? item.drillKey}</td>
          <td>{item.status}</td>
          <td>{item.operatorName}</td>
          <td>{new Date(item.completedAt ?? item.recordedAt).toLocaleString()}</td>
          <td>{item.evidenceLinks.length ? item.evidenceLinks.join(', ') : '—'}</td>
        </tr>
      )),
    [pilotHealth, releaseEvidence],
  );

  const cohortBatchRows = useMemo(
    () =>
      (pilotHealth?.cohort.recentBatches ?? []).map((batch) => (
        <tr key={batch.id}>
          <td>{batch.name}</td>
          <td>{batch.source}</td>
          <td>{batch.maxUses ?? 'n/a'}</td>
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
        label: 'Invites sent',
        last24h: pilotHealth.kpis.last24h.invitesSent.toString(),
        last7d: pilotHealth.kpis.last7d.invitesSent.toString(),
      },
      {
        label: 'Invites redeemed',
        last24h: pilotHealth.kpis.last24h.invitesRedeemed.toString(),
        last7d: pilotHealth.kpis.last7d.invitesRedeemed.toString(),
      },
      {
        label: 'Waitlist entries',
        last24h: pilotHealth.kpis.last24h.waitlistEntries.toString(),
        last7d: pilotHealth.kpis.last7d.waitlistEntries.toString(),
      },
      {
        label: 'Onboarding completion rate',
        last24h: formatPercent(pilotHealth.kpis.last24h.onboardingCompletionRate),
        last7d: formatPercent(pilotHealth.kpis.last7d.onboardingCompletionRate),
      },
      {
        label: 'Verification start rate',
        last24h: formatPercent(pilotHealth.kpis.last24h.verificationStartRate),
        last7d: formatPercent(pilotHealth.kpis.last7d.verificationStartRate),
      },
      {
        label: 'Verification completion rate',
        last24h: formatPercent(pilotHealth.kpis.last24h.verificationCompletionRate),
        last7d: formatPercent(pilotHealth.kpis.last7d.verificationCompletionRate),
      },
      {
        label: 'Reports escalated',
        last24h: pilotHealth.kpis.last24h.reportsEscalated.toString(),
        last7d: pilotHealth.kpis.last7d.reportsEscalated.toString(),
      },
      {
        label: 'Privacy requests',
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
          <td>
            {item.providerConfigured ? (item.providerName ?? 'Configured') : 'Not configured'}
          </td>
          <td>{new Date(item.lastHealthCheckAt).toLocaleString()}</td>
          <td>{item.disabledReason ?? item.memberClaim}</td>
        </tr>
      )),
    [pilotHealth],
  );

  const latestSignoff =
    releaseEvidence?.latestSignoff ?? pilotHealth?.operations.smoke.latest ?? null;
  const latestAttestation = releaseEvidence?.latestAttestation ?? null;
  const latestHealthCapture = releaseEvidence?.latestHealthCapture ?? null;
  const launchPosture = releaseEvidence?.launchPosture ?? null;
  const activationGate =
    releaseEvidence?.activationGate ?? pilotHealth?.cohort.activationGate ?? null;
  const drillSummary = releaseEvidence?.drillSummary ?? activationGate?.drillSummary ?? null;
  const activationConfirmationToken = pilotHealth
    ? `ACTIVATE FIRST COHORT ${pilotHealth.region.regionKey.toUpperCase()}`
    : 'ACTIVATE FIRST COHORT';
  const freezeConfirmationToken = pilotHealth
    ? `FREEZE PILOT ${pilotHealth.region.regionKey.toUpperCase()}`
    : 'FREEZE PILOT';
  const evidenceExportDate = new Date().toISOString().slice(0, 10);
  const conciergeActionability = useMemo(
    () =>
      buildConciergeActionability(
        conciergeWorkspace?.match ?? null,
        conciergeWorkspace?.member ?? null,
      ),
    [conciergeWorkspace],
  );
  const conciergeMemberReliability = useMemo(
    () => buildMemberReliabilitySummary(conciergeWorkspace?.member ?? null),
    [conciergeWorkspace],
  );
  const conciergeFollowThrough = useMemo(
    () => buildMatchFollowThroughSummary(conciergeWorkspace?.match ?? null),
    [conciergeWorkspace],
  );
  const selectedConciergeTargetLabel =
    conciergeTargetType === 'member'
      ? (conciergeWorkspace?.member?.member.displayName ?? 'No member selected')
      : conciergeWorkspace?.match?.members.map((item) => item.displayName).join(' + ') ||
        'No match selected';
  const selectedConciergeQueueState =
    conciergeTargetType === 'member'
      ? (conciergeWorkspace?.member?.queueState ?? null)
      : (conciergeWorkspace?.match?.queueState ?? null);
  const selectedConciergePanel =
    conciergeTargetType === 'member'
      ? (conciergeWorkspace?.actions.member ?? null)
      : (conciergeWorkspace?.actions.match ?? null);
  const selectedWarmIntroAction = useMemo(
    () => findLatestConciergeActionByType(selectedConciergePanel?.history, 'warm_intro_packet'),
    [selectedConciergePanel?.history],
  );
  const selectedGuidedNudgeAction = useMemo(
    () => findLatestConciergeActionByType(selectedConciergePanel?.history, 'guided_nudge'),
    [selectedConciergePanel?.history],
  );
  const selectedWarmIntroViewedEvent = useMemo(
    () =>
      findLatestTimelineEvent(
        selectedConciergePanel?.timeline,
        'concierge_intro.viewed',
        selectedWarmIntroAction?.id ?? null,
      ),
    [selectedConciergePanel?.timeline, selectedWarmIntroAction?.id],
  );

  useEffect(() => {
    if (!conciergeWorkspace) {
      return;
    }

    if (conciergeTargetType === 'match' && !conciergeWorkspace.match && conciergeWorkspace.member) {
      setConciergeTargetType('member');
      return;
    }
    if (
      conciergeTargetType === 'member' &&
      !conciergeWorkspace.member &&
      conciergeWorkspace.match
    ) {
      setConciergeTargetType('match');
    }
  }, [conciergeTargetType, conciergeWorkspace]);

  useEffect(() => {
    if (!conciergeWorkspace) {
      return;
    }

    const visibleCount =
      conciergeWorkspace.queue.members.filter(
        (item) => item.queueState.bucket === conciergeQueueBucket,
      ).length +
      conciergeWorkspace.queue.matches.filter(
        (item) => item.queueState.bucket === conciergeQueueBucket,
      ).length;

    if (visibleCount > 0) {
      return;
    }

    const selectedBucket =
      (conciergeTargetType === 'member'
        ? (conciergeWorkspace.member?.queueState.bucket ??
          conciergeWorkspace.match?.queueState.bucket)
        : (conciergeWorkspace.match?.queueState.bucket ??
          conciergeWorkspace.member?.queueState.bucket)) ?? null;

    if (selectedBucket && selectedBucket !== conciergeQueueBucket) {
      setConciergeQueueBucket(selectedBucket);
    }
  }, [conciergeQueueBucket, conciergeTargetType, conciergeWorkspace]);

  useEffect(() => {
    if (!conciergeWorkspace || !selectedConciergePanel) {
      return;
    }

    const sourceAction =
      selectedConciergePanel.activeAction ?? selectedConciergePanel.latestAction ?? null;
    setConciergeDraftMode(sourceAction ? 'current' : 'new');
    setConciergeActionForm(
      hydrateConciergeActionForm(
        conciergeTargetType,
        sourceAction,
        selectedConciergeQueueState?.reasonSummary ?? null,
      ),
    );
  }, [
    conciergeTargetType,
    conciergeWorkspace,
    selectedConciergePanel,
    selectedConciergeQueueState,
  ]);

  useEffect(() => {
    const viewerAdminId = conciergeWorkspace?.viewerAdminId ?? '';
    setIntroPacketForm(
      hydrateIntroPacketForm(
        selectedWarmIntroAction,
        selectedConciergeQueueState?.reasonSummary ?? null,
        viewerAdminId,
      ),
    );
  }, [
    conciergeWorkspace?.viewerAdminId,
    selectedConciergeQueueState?.reasonSummary,
    selectedWarmIntroAction,
  ]);

  useEffect(() => {
    const suggestedPromptFamily = conciergeActionability?.suggestedPromptFamily ?? 'warm_intro';
    const viewerAdminId = conciergeWorkspace?.viewerAdminId ?? '';
    setNudgeActionForm(
      hydrateNudgeActionForm(
        selectedGuidedNudgeAction,
        suggestedPromptFamily,
        conciergeActionability?.reasonSummary ?? selectedConciergeQueueState?.reasonSummary ?? null,
        viewerAdminId,
      ),
    );
  }, [
    conciergeActionability?.reasonSummary,
    conciergeActionability?.suggestedPromptFamily,
    conciergeWorkspace?.viewerAdminId,
    selectedConciergeQueueState?.reasonSummary,
    selectedGuidedNudgeAction,
  ]);

  const runAction = async (work: () => Promise<void>, successMessage: string) => {
    setActionState('working');
    setActionMessage(null);
    try {
      await work();
      await loadAdminPanels();
      setActionState('success');
      setActionMessage(successMessage);
    } catch (err) {
      console.error(err);
      setActionState('error');
      setActionMessage((err as Error).message);
    }
  };

  const runConciergeAction = async (work: () => Promise<void>, successMessage: string) => {
    setConciergeActionState('working');
    setConciergeActionMessage(null);
    try {
      await work();
      await loadConciergeWorkspace();
      setConciergeActionState('success');
      setConciergeActionMessage(successMessage);
    } catch (err) {
      console.error(err);
      setConciergeActionState('error');
      setConciergeActionMessage((err as Error).message);
    }
  };

  const resetConciergeActionForm = () => {
    const sourceAction =
      selectedConciergePanel?.activeAction ?? selectedConciergePanel?.latestAction ?? null;
    setConciergeDraftMode(sourceAction ? 'current' : 'new');
    setConciergeActionForm(
      hydrateConciergeActionForm(
        conciergeTargetType,
        sourceAction,
        selectedConciergeQueueState?.reasonSummary ?? null,
      ),
    );
  };

  const startNewConciergeAction = () => {
    setConciergeDraftMode('new');
    setConciergeActionForm({
      ...buildEmptyConciergeActionForm(conciergeTargetType),
      status:
        selectedConciergeQueueState?.bucket === 'safety_follow_up'
          ? 'safety_review'
          : 'needs_action',
      summary: selectedConciergeQueueState?.reasonSummary ?? '',
      assignedTo: conciergeWorkspace?.viewerAdminId ?? '',
    });
  };

  const claimConciergeActionToViewer = () => {
    const viewerAdminId = conciergeWorkspace?.viewerAdminId ?? null;
    if (!viewerAdminId) {
      return;
    }

    if (selectedConciergePanel?.latestAction && conciergeDraftMode !== 'new') {
      void runConciergeAction(async () => {
        await patchJson<{ ok: true }>(
          '/api/admin/concierge/actions/' + selectedConciergePanel.latestAction!.id,
          {
            assignedTo: viewerAdminId,
          },
        );
      }, 'Concierge action claimed.');
      return;
    }

    setConciergeActionForm((current) => ({
      ...current,
      assignedTo: viewerAdminId,
    }));
  };

  const saveConciergeAction = () => {
    const targetId =
      conciergeTargetType === 'member'
        ? (conciergeWorkspace?.member?.member.id ?? null)
        : (conciergeWorkspace?.match?.match.matchId ?? null);
    if (!targetId) {
      return;
    }

    const payload = {
      actionType: conciergeActionForm.actionType,
      status: conciergeActionForm.status,
      summary: conciergeActionForm.summary.trim(),
      body: conciergeActionForm.body.trim() || null,
      reasonTags: parseReasonTagsCsv(conciergeActionForm.reasonTagsCsv),
      draftText: conciergeActionForm.draftText.trim() || null,
      assignedTo: conciergeActionForm.assignedTo.trim() || null,
    };

    if (!payload.summary) {
      setConciergeActionState('error');
      setConciergeActionMessage('Action summary is required.');
      return;
    }

    const currentAction = selectedConciergePanel?.latestAction ?? null;
    void runConciergeAction(
      async () => {
        if (conciergeDraftMode === 'new' || !currentAction) {
          await postJson<{ ok: true }>('/api/admin/concierge/actions', {
            targetType: conciergeTargetType,
            targetId,
            ...payload,
          });
          return;
        }

        await patchJson<{ ok: true }>(`/api/admin/concierge/actions/${currentAction.id}`, payload);
      },
      conciergeDraftMode === 'new' || !currentAction
        ? 'Concierge action created.'
        : 'Concierge action updated.',
    );
  };

  const resetIntroPacketForm = () => {
    setIntroPacketForm(
      hydrateIntroPacketForm(
        selectedWarmIntroAction,
        selectedConciergeQueueState?.reasonSummary ?? null,
        conciergeWorkspace?.viewerAdminId ?? '',
      ),
    );
  };

  const saveIntroPacket = () => {
    const targetId = conciergeWorkspace?.match?.match.matchId ?? null;
    if (!targetId) {
      return;
    }

    const whyThisCouldWork = parseWarmIntroBullets(introPacketForm.whyThisCouldWorkText);
    const payload = {
      actionType: 'warm_intro_packet',
      status: deriveWarmIntroActionStatus(introPacketForm.workflowStatus),
      workflowStatus: introPacketForm.workflowStatus,
      audience: introPacketForm.audience,
      summary: introPacketForm.summary.trim(),
      body: introPacketForm.internalNote.trim() || null,
      reasonTags: parseReasonTagsCsv(introPacketForm.reasonTagsCsv),
      assignedTo: introPacketForm.assignedTo.trim() || null,
      memberContent: {
        headline: introPacketForm.headline.trim(),
        whyThisCouldWork,
        conversationStarter: introPacketForm.conversationStarter.trim(),
        goodNextStep: introPacketForm.goodNextStep.trim(),
        safetyNote: introPacketForm.safetyNote.trim() || null,
      },
    };

    if (
      !payload.summary ||
      !payload.memberContent.headline ||
      !payload.memberContent.conversationStarter ||
      !payload.memberContent.goodNextStep ||
      !payload.memberContent.whyThisCouldWork.length
    ) {
      setConciergeActionState('error');
      setConciergeActionMessage(
        'Warm intro packets need a summary, headline, at least one why-this-could-work bullet, a conversation starter, and a next step.',
      );
      return;
    }

    void runConciergeAction(
      async () => {
        if (!selectedWarmIntroAction) {
          await postJson<{ ok: true }>('/api/admin/concierge/actions', {
            targetType: 'match',
            targetId,
            ...payload,
          });
          return;
        }

        await patchJson<{ ok: true }>(
          `/api/admin/concierge/actions/${selectedWarmIntroAction.id}`,
          payload,
        );
      },
      selectedWarmIntroAction ? 'Warm intro packet updated.' : 'Warm intro packet created.',
    );
  };

  const resetGuidedNudgeForm = () => {
    setNudgeActionForm(
      hydrateNudgeActionForm(
        selectedGuidedNudgeAction,
        conciergeActionability?.suggestedPromptFamily ?? 'warm_intro',
        conciergeActionability?.reasonSummary ?? selectedConciergeQueueState?.reasonSummary ?? null,
        conciergeWorkspace?.viewerAdminId ?? '',
      ),
    );
  };

  const generateGuidedNudgeDraft = () => {
    const draft = buildConciergeDraft(
      nudgeActionForm.promptFamily,
      conciergeWorkspace?.match ?? null,
      conciergeWorkspace?.member ?? null,
      conciergeActionability,
    );
    setNudgeActionForm((current) => ({
      ...current,
      summary:
        current.summary.trim() || draft?.title || conciergeActionability?.recommendedAction || '',
      draftText: draft?.draft ?? current.draftText,
      reasonTagsCsv:
        current.reasonTagsCsv.trim() ||
        [conciergeActionability?.state ?? null, nudgeActionForm.promptFamily]
          .filter(Boolean)
          .join(', '),
    }));
  };

  const currentNudgeDraftPreview = useMemo(
    () =>
      buildConciergeDraft(
        nudgeActionForm.promptFamily,
        conciergeWorkspace?.match ?? null,
        conciergeWorkspace?.member ?? null,
        conciergeActionability,
      ),
    [
      conciergeActionability,
      conciergeWorkspace?.match,
      conciergeWorkspace?.member,
      nudgeActionForm.promptFamily,
    ],
  );

  const saveGuidedNudge = () => {
    const targetId = conciergeWorkspace?.match?.match.matchId ?? null;
    if (!targetId) {
      return;
    }

    const payload = {
      actionType: 'guided_nudge',
      status: deriveGuidedNudgeActionStatus(nudgeActionForm.workflowStatus),
      workflowStatus: nudgeActionForm.workflowStatus,
      summary: nudgeActionForm.summary.trim(),
      body: nudgeActionForm.internalNote.trim() || null,
      reasonTags: parseReasonTagsCsv(nudgeActionForm.reasonTagsCsv),
      draftProvenance: buildDraftProvenance(
        conciergeActionability,
        nudgeActionForm.promptFamily,
        nudgeActionForm.overrideReason,
      ),
      draftText: nudgeActionForm.draftText.trim() || null,
      assignedTo: nudgeActionForm.assignedTo.trim() || null,
    };

    if (!payload.summary || !payload.draftText) {
      setConciergeActionState('error');
      setConciergeActionMessage(
        'Guided nudges need a summary and draft text before they can be logged.',
      );
      return;
    }

    void runConciergeAction(
      async () => {
        if (!selectedGuidedNudgeAction) {
          await postJson<{ ok: true }>('/api/admin/concierge/actions', {
            targetType: 'match',
            targetId,
            ...payload,
          });
          return;
        }

        await patchJson<{ ok: true }>(
          `/api/admin/concierge/actions/${selectedGuidedNudgeAction.id}`,
          payload,
        );
      },
      selectedGuidedNudgeAction ? 'Guided nudge updated.' : 'Guided nudge created.',
    );
  };

  const saveAttestation = () =>
    runAction(async () => {
      await postJson<{ ok: true; item: ReleaseAttestationCaptureRecord }>(
        '/api/admin/release/attestation',
        {
          environmentLabel: attestationForm.environmentLabel,
          environmentTag: attestationForm.environmentTag,
          attestation: {
            operatorName: attestationForm.operatorName,
            operatorRole: attestationForm.operatorRole || null,
            approverName: attestationForm.approverName,
            approverRole: attestationForm.approverRole || null,
            commitSha: attestationForm.commitSha,
            apiUrlUsed: attestationForm.apiUrlUsed,
            webUrlUsed: attestationForm.webUrlUsed,
            startedAt: localInputToIso(attestationForm.startedAt),
            endedAt: localInputToIso(attestationForm.endedAt),
            correctUrlsConfirmed: attestationForm.correctUrlsConfirmed,
            correctLaunchModeConfirmed: attestationForm.correctLaunchModeConfirmed,
            goNoGoCriteriaAcknowledged: attestationForm.goNoGoCriteriaAcknowledged,
            expectedLaunchMode: attestationForm.expectedLaunchMode,
            observedLaunchMode: attestationForm.observedLaunchMode || null,
            notes: attestationForm.notes || null,
            evidenceLinks: attestationForm.evidenceLinksCsv
              .split(',')
              .map((item) => item.trim())
              .filter(Boolean),
          },
          manualChecks: manualCheckKeys.reduce<Record<string, ReleaseManualCheck>>((acc, key) => {
            acc[key] = {
              status: attestationForm.manualChecks[key] ? 'passed' : 'not_run',
              notes: null,
              evidenceLinks: [],
            };
            return acc;
          }, {}),
        },
      );
    }, 'Attestation captured.');

  const captureHealth = () =>
    runAction(async () => {
      if (!pilotHealth) {
        throw new Error('Pilot health is not loaded.');
      }
      await postJson<{ ok: true; item: ReleaseHealthCaptureRecord }>(
        '/api/admin/release/health/capture',
        {
          environmentLabel: attestationForm.environmentLabel,
          environmentTag: attestationForm.environmentTag,
          regionKey: pilotHealth.region.regionKey,
          notes: healthCaptureNotes || null,
        },
      );
    }, 'Protected live health captured.');

  const recordDrill = () =>
    runAction(async () => {
      await postJson<{ ok: true; item: PilotDrillRecord }>('/api/admin/release/drills', {
        drillKey: drillForm.drillKey,
        status: drillForm.status,
        environmentLabel: drillForm.environmentLabel,
        environmentTag: drillForm.environmentTag,
        commitSha: drillForm.commitSha,
        operatorName: drillForm.operatorName,
        reviewerName: drillForm.reviewerName,
        startedAt: drillForm.startedAt ? localInputToIso(drillForm.startedAt) : null,
        completedAt: drillForm.completedAt ? localInputToIso(drillForm.completedAt) : null,
        triggerMethod: drillForm.triggerMethod,
        observedState: drillForm.observedState,
        actionTaken: drillForm.actionTaken,
        recoveryConfirmed: drillForm.recoveryConfirmed,
        evidenceLinks: drillForm.evidenceLinksCsv
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
        followUpNotes: drillForm.followUpNotes || null,
        recordedAt: new Date().toISOString(),
      });
    }, 'Drill evidence recorded.');

  const activateFirstCohort = () =>
    runAction(async () => {
      if (!pilotHealth) {
        throw new Error('Pilot health is not loaded.');
      }
      await postJson<{ ok: true }>(
        `/api/admin/pilot/${pilotHealth.region.regionKey}/activate-first-cohort`,
        {
          confirmationText: activationConfirmation,
          reason: activationReason || null,
        },
      );
    }, 'First cohort activated.');

  const freezePilot = () =>
    runAction(async () => {
      if (!pilotHealth) {
        throw new Error('Pilot health is not loaded.');
      }
      await postJson<{ ok: true }>(`/api/admin/pilot/${pilotHealth.region.regionKey}/freeze`, {
        confirmationText: freezeConfirmation,
        reason: freezeReason,
        targetMode: freezeTargetMode,
      });
    }, 'Pilot freeze recorded.');

  const exportEvidence = () => {
    if (!releaseEvidence) {
      return;
    }
    downloadBlob(
      `release-packet-${evidenceExportDate}.json`,
      `${JSON.stringify(releaseEvidence, null, 2)}\n`,
      'application/json',
    );
  };

  const exportDecisionSummary = () => {
    if (!releaseEvidence?.decisionSummaryMarkdown) {
      return;
    }
    downloadBlob(
      `release-decision-summary-${evidenceExportDate}.md`,
      releaseEvidence.decisionSummaryMarkdown,
      'text/markdown',
    );
  };

  const exportBlockerLedger = () => {
    if (!releaseEvidence?.blockerLedger.length) {
      return;
    }
    downloadBlob(
      `release-blocker-ledger-${evidenceExportDate}.txt`,
      `${releaseEvidence.blockerLedger.map((item) => `- ${item}`).join('\n')}\n`,
      'text/plain',
    );
  };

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
            <select
              value={identityFilter}
              onChange={(e) => setIdentityFilter(e.target.value as any)}
            >
              <option value="pending">Pending</option>
              <option value="unverified">Unverified</option>
              <option value="rejected">Rejected</option>
            </select>
          </label>
          <button
            onClick={() => {
              void loadAdminPanels();
              void loadConciergeWorkspace();
            }}
            disabled={state === 'loading' || conciergeLoadState === 'loading'}
          >
            Refresh
          </button>
        </div>
      </header>

      {error ? <div className="ops-error">Error: {error}</div> : null}
      {partialDataWarning ? (
        <div className="ops-note ops-note--watch" role="status">
          {partialDataWarning}
        </div>
      ) : null}

      <section className="ops-grid">
        <div className="ops-card ops-card--wide">
          <div className="ops-card__header">
            <h2>Concierge workspace</h2>
            <p className="muted">
              Open one operator view for member state, match state, next-best action, and an
              assistive draft.
            </p>
          </div>
          {conciergeLoadWarning ? (
            <div className="ops-note ops-note--watch" role="status">
              {conciergeLoadWarning}
            </div>
          ) : null}
          {conciergeWorkspace ? (
            <div className="space-y-4">
              <div className="ops-note">
                Workspace generated {new Date(conciergeWorkspace.generatedAt).toLocaleString()} ·
                selected member {conciergeWorkspace.member?.member.displayName ?? 'none'} · selected
                match{' '}
                {conciergeWorkspace.match?.members.map((item) => item.displayName).join(' + ') ??
                  'none'}
                {conciergeWorkspace.experiments.queueStrategy
                  ? ` · strategy ${formatJourneyExperimentKeyLabel(
                      conciergeWorkspace.experiments.queueStrategy.key,
                    )} / ${formatJourneyExperimentVariantLabel(
                      conciergeWorkspace.experiments.queueStrategy,
                    )}`
                  : ''}
              </div>
              {conciergeActionMessage ? (
                <div
                  className={`ops-note ops-note--${
                    conciergeActionState === 'error'
                      ? 'alert'
                      : conciergeActionState === 'success'
                        ? 'healthy'
                        : 'watch'
                  }`}
                >
                  {conciergeActionMessage}
                </div>
              ) : null}
              <div className="grid gap-4 xl:grid-cols-[22rem,minmax(0,1fr)]">
                <aside className="space-y-4">
                  <ConciergeQueueList
                    coverage={conciergeWorkspace.queue.coverage}
                    bucketCounts={conciergeWorkspace.queue.bucketCounts}
                    members={conciergeWorkspace.queue.members}
                    matches={conciergeWorkspace.queue.matches}
                    selectedBucket={conciergeQueueBucket}
                    selectedMemberId={conciergeWorkspace.selectedMemberId}
                    selectedMatchId={conciergeWorkspace.selectedMatchId}
                    queueStrategyExperiment={conciergeWorkspace.experiments.queueStrategy}
                    onSelectBucket={setConciergeQueueBucket}
                    onSelectMember={(memberId, matchId) => {
                      setConciergeTargetType('member');
                      setConciergeSelection({
                        memberId,
                        matchId: matchId ?? conciergeWorkspace.selectedMatchId,
                      });
                    }}
                    onSelectMatch={(matchId) => {
                      setConciergeTargetType('match');
                      setConciergeSelection({ memberId: null, matchId });
                    }}
                  />
                </aside>

                <div className="space-y-4">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setConciergeTargetType('member')}
                      className={[
                        'rounded-md border px-3 py-1.5 text-xs font-semibold',
                        conciergeTargetType === 'member'
                          ? 'border-[var(--verami-color-primary)] bg-[color:rgba(20,184,166,0.08)] text-[var(--verami-color-primary)]'
                          : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400',
                      ].join(' ')}
                    >
                      Member target
                    </button>
                    <button
                      type="button"
                      onClick={() => setConciergeTargetType('match')}
                      className={[
                        'rounded-md border px-3 py-1.5 text-xs font-semibold',
                        conciergeTargetType === 'match'
                          ? 'border-[var(--verami-color-primary)] bg-[color:rgba(20,184,166,0.08)] text-[var(--verami-color-primary)]'
                          : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400',
                      ].join(' ')}
                    >
                      Match target
                    </button>
                    {selectedConciergeQueueState ? (
                      <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">
                        {conciergeQueueBucketLabels[selectedConciergeQueueState.bucket]}
                      </span>
                    ) : null}
                    {conciergeWorkspace.experiments.queueStrategy ? (
                      <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-800">
                        {formatJourneyExperimentKeyLabel(
                          conciergeWorkspace.experiments.queueStrategy.key,
                        )}{' '}
                        ·{' '}
                        {formatJourneyExperimentVariantLabel(
                          conciergeWorkspace.experiments.queueStrategy,
                        )}
                      </span>
                    ) : null}
                    {selectedConciergeQueueState?.latestAction ? (
                      <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">
                        {conciergeActionTypeLabels[
                          selectedConciergeQueueState.latestAction.actionType as ConciergeActionType
                        ] ?? selectedConciergeQueueState.latestAction.actionType}
                      </span>
                    ) : null}
                    {conciergeWorkspace.experiments.queueStrategy?.latestOutcomeType ? (
                      <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">
                        {formatJourneyExperimentOutcomeLabel(
                          conciergeWorkspace.experiments.queueStrategy.latestOutcomeType,
                        )}
                      </span>
                    ) : null}
                  </div>

                  {conciergeWorkspace.member ? (
                    <MemberDossierCard
                      dossier={conciergeWorkspace.member}
                      reliability={conciergeMemberReliability}
                      selectedMatchId={conciergeWorkspace.selectedMatchId}
                      onSelectMatch={(matchId) => {
                        setConciergeTargetType('match');
                        setConciergeSelection({ matchId });
                      }}
                    />
                  ) : (
                    <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-500">
                      Select a member to load their dossier.
                    </div>
                  )}

                  {conciergeWorkspace.match ? (
                    <MatchDossierCard
                      dossier={conciergeWorkspace.match}
                      member={conciergeWorkspace.member}
                      actionability={conciergeActionability}
                      followThrough={conciergeFollowThrough}
                      planReadiness={conciergeActionability?.planReadiness ?? null}
                      selectedMemberId={conciergeWorkspace.selectedMemberId}
                      onSelectMember={(memberId) => {
                        setConciergeTargetType('member');
                        setConciergeSelection({ memberId });
                      }}
                    />
                  ) : (
                    <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-500">
                      Select a match to load the dossier.
                    </div>
                  )}

                  <ConciergeAssignmentCard
                    targetType={conciergeTargetType}
                    targetLabel={selectedConciergeTargetLabel}
                    viewerAdminId={conciergeWorkspace.viewerAdminId}
                    action={
                      selectedConciergePanel?.activeAction ??
                      selectedConciergePanel?.latestAction ??
                      null
                    }
                    actionCount={selectedConciergePanel?.history.length ?? 0}
                    onClaim={claimConciergeActionToViewer}
                    onStartNew={startNewConciergeAction}
                  />

                  <ConciergeActionEditorCard
                    targetType={conciergeTargetType}
                    targetLabel={selectedConciergeTargetLabel}
                    currentAction={
                      selectedConciergePanel?.activeAction ??
                      selectedConciergePanel?.latestAction ??
                      null
                    }
                    createMode={conciergeDraftMode === 'new'}
                    busy={conciergeActionState === 'working'}
                    form={conciergeActionForm}
                    onChange={(next) =>
                      setConciergeActionForm((current) => ({
                        ...current,
                        ...next,
                      }))
                    }
                    onSubmit={saveConciergeAction}
                    onReset={resetConciergeActionForm}
                  />

                  {conciergeWorkspace.match ? (
                    <>
                      <IntroPacketEditorCard
                        targetLabel={selectedConciergeTargetLabel}
                        currentPacket={selectedWarmIntroAction}
                        busy={conciergeActionState === 'working'}
                        form={introPacketForm}
                        onChange={(next) =>
                          setIntroPacketForm((current) => ({
                            ...current,
                            ...next,
                          }))
                        }
                        onSubmit={saveIntroPacket}
                        onReset={resetIntroPacketForm}
                      />

                      <IntroPacketPreviewCard
                        packet={selectedWarmIntroAction}
                        viewedEvent={selectedWarmIntroViewedEvent}
                      />

                      <NudgeActionCard
                        currentAction={selectedGuidedNudgeAction}
                        actionability={conciergeActionability}
                        busy={conciergeActionState === 'working'}
                        form={nudgeActionForm}
                        draftPreview={currentNudgeDraftPreview}
                        onChange={(next) =>
                          setNudgeActionForm((current) => ({
                            ...current,
                            ...next,
                          }))
                        }
                        onGenerateDraft={generateGuidedNudgeDraft}
                        onSubmit={saveGuidedNudge}
                        onReset={resetGuidedNudgeForm}
                      />
                    </>
                  ) : null}

                  <ConciergeDraftCard
                    match={conciergeWorkspace.match}
                    member={conciergeWorkspace.member}
                    actionability={conciergeActionability}
                  />

                  <ConciergeActionTimelineCard
                    history={selectedConciergePanel?.history ?? []}
                    timeline={selectedConciergePanel?.timeline ?? []}
                  />
                </div>
              </div>
            </div>
          ) : (
            <p className="muted">Concierge workspace is not available yet.</p>
          )}
        </div>

        <div className="ops-card ops-card--wide">
          <div className="ops-card__header">
            <h2>Release evidence controls</h2>
            <p className="muted">
              Capture attestation, protected health, drill evidence, and explicit activation or
              freeze events without hand-authored JSON.
            </p>
          </div>
          {actionMessage ? (
            <div
              className={`ops-note ops-note--${actionState === 'error' ? 'alert' : actionState === 'success' ? 'healthy' : 'watch'}`}
            >
              {actionMessage}
            </div>
          ) : null}
          <div className="ops-note">
            Latest attestation{' '}
            {latestAttestation ? new Date(latestAttestation.recordedAt).toLocaleString() : 'none'} ·
            latest health capture{' '}
            {latestHealthCapture
              ? new Date(latestHealthCapture.capturedAt).toLocaleString()
              : 'none'}
          </div>
          <div className={`ops-note ops-note--${releasePostureTone(launchPosture?.status)}`}>
            Authoritative outcome{' '}
            {formatStatusLabel(
              latestSignoff?.authoritativeOutcome ?? launchPosture?.authoritativeOutcome,
            )}{' '}
            · run mode {launchPosture?.dryRun ? 'dry-run' : 'live'} · source{' '}
            {launchPosture?.source ?? latestSignoff?.releaseMetadata?.source ?? 'unknown'}
          </div>
          <div className="ops-form-grid">
            <div className="ops-form-panel">
              <h3>Attestation</h3>
              <div className="ops-form">
                <label>
                  Environment label
                  <input
                    value={attestationForm.environmentLabel}
                    onChange={(event) =>
                      setAttestationForm((current) => ({
                        ...current,
                        environmentLabel: event.target.value,
                      }))
                    }
                  />
                </label>
                <label>
                  Environment tag
                  <input
                    value={attestationForm.environmentTag}
                    onChange={(event) =>
                      setAttestationForm((current) => ({
                        ...current,
                        environmentTag: event.target.value,
                      }))
                    }
                  />
                </label>
                <label>
                  Operator
                  <input
                    value={attestationForm.operatorName}
                    onChange={(event) =>
                      setAttestationForm((current) => ({
                        ...current,
                        operatorName: event.target.value,
                      }))
                    }
                  />
                </label>
                <label>
                  Operator role
                  <input
                    value={attestationForm.operatorRole}
                    onChange={(event) =>
                      setAttestationForm((current) => ({
                        ...current,
                        operatorRole: event.target.value,
                      }))
                    }
                  />
                </label>
                <label>
                  Approver
                  <input
                    value={attestationForm.approverName}
                    onChange={(event) =>
                      setAttestationForm((current) => ({
                        ...current,
                        approverName: event.target.value,
                      }))
                    }
                  />
                </label>
                <label>
                  Approver role
                  <input
                    value={attestationForm.approverRole}
                    onChange={(event) =>
                      setAttestationForm((current) => ({
                        ...current,
                        approverRole: event.target.value,
                      }))
                    }
                  />
                </label>
                <label>
                  Commit SHA
                  <input
                    value={attestationForm.commitSha}
                    onChange={(event) =>
                      setAttestationForm((current) => ({
                        ...current,
                        commitSha: event.target.value,
                      }))
                    }
                  />
                </label>
                <label>
                  API URL used
                  <input
                    value={attestationForm.apiUrlUsed}
                    onChange={(event) =>
                      setAttestationForm((current) => ({
                        ...current,
                        apiUrlUsed: event.target.value,
                      }))
                    }
                  />
                </label>
                <label>
                  Web URL used
                  <input
                    value={attestationForm.webUrlUsed}
                    onChange={(event) =>
                      setAttestationForm((current) => ({
                        ...current,
                        webUrlUsed: event.target.value,
                      }))
                    }
                  />
                </label>
                <label>
                  Started at
                  <input
                    type="datetime-local"
                    value={attestationForm.startedAt}
                    onChange={(event) =>
                      setAttestationForm((current) => ({
                        ...current,
                        startedAt: event.target.value,
                      }))
                    }
                  />
                </label>
                <label>
                  Ended at
                  <input
                    type="datetime-local"
                    value={attestationForm.endedAt}
                    onChange={(event) =>
                      setAttestationForm((current) => ({ ...current, endedAt: event.target.value }))
                    }
                  />
                </label>
                <label>
                  Expected launch mode
                  <input
                    value={attestationForm.expectedLaunchMode}
                    onChange={(event) =>
                      setAttestationForm((current) => ({
                        ...current,
                        expectedLaunchMode: event.target.value,
                      }))
                    }
                  />
                </label>
                <label>
                  Observed launch mode
                  <input
                    value={attestationForm.observedLaunchMode}
                    onChange={(event) =>
                      setAttestationForm((current) => ({
                        ...current,
                        observedLaunchMode: event.target.value,
                      }))
                    }
                  />
                </label>
                <label className="ops-form-full">
                  Evidence links
                  <input
                    value={attestationForm.evidenceLinksCsv}
                    onChange={(event) =>
                      setAttestationForm((current) => ({
                        ...current,
                        evidenceLinksCsv: event.target.value,
                      }))
                    }
                    placeholder="Comma-separated URLs"
                  />
                </label>
                <label className="ops-form-full">
                  Notes
                  <textarea
                    value={attestationForm.notes}
                    onChange={(event) =>
                      setAttestationForm((current) => ({ ...current, notes: event.target.value }))
                    }
                    rows={3}
                  />
                </label>
                <div className="ops-checklist ops-form-full">
                  {manualCheckKeys.map((key) => (
                    <label key={key} className="ops-checkbox">
                      <input
                        type="checkbox"
                        checked={attestationForm.manualChecks[key]}
                        onChange={(event) =>
                          setAttestationForm((current) => ({
                            ...current,
                            manualChecks: {
                              ...current.manualChecks,
                              [key]: event.target.checked,
                            },
                          }))
                        }
                      />
                      <span>{releaseManualCheckLabels[key]}</span>
                    </label>
                  ))}
                </div>
                <div className="ops-checklist ops-form-full">
                  <label className="ops-checkbox">
                    <input
                      type="checkbox"
                      checked={attestationForm.correctUrlsConfirmed}
                      onChange={(event) =>
                        setAttestationForm((current) => ({
                          ...current,
                          correctUrlsConfirmed: event.target.checked,
                        }))
                      }
                    />
                    <span>Correct URLs confirmed</span>
                  </label>
                  <label className="ops-checkbox">
                    <input
                      type="checkbox"
                      checked={attestationForm.correctLaunchModeConfirmed}
                      onChange={(event) =>
                        setAttestationForm((current) => ({
                          ...current,
                          correctLaunchModeConfirmed: event.target.checked,
                        }))
                      }
                    />
                    <span>Correct launch mode confirmed</span>
                  </label>
                  <label className="ops-checkbox">
                    <input
                      type="checkbox"
                      checked={attestationForm.goNoGoCriteriaAcknowledged}
                      onChange={(event) =>
                        setAttestationForm((current) => ({
                          ...current,
                          goNoGoCriteriaAcknowledged: event.target.checked,
                        }))
                      }
                    />
                    <span>Go / no-go criteria acknowledged</span>
                  </label>
                </div>
                <button onClick={() => void saveAttestation()} disabled={actionState === 'working'}>
                  Capture attestation
                </button>
              </div>
            </div>

            <div className="ops-form-panel">
              <h3>Health, drills, and controls</h3>
              <div className="ops-form">
                <label className="ops-form-full">
                  Protected health notes
                  <textarea
                    value={healthCaptureNotes}
                    onChange={(event) => setHealthCaptureNotes(event.target.value)}
                    rows={2}
                  />
                </label>
                <button onClick={() => void captureHealth()} disabled={actionState === 'working'}>
                  Capture live health now
                </button>
                <label>
                  Drill
                  <select
                    value={drillForm.drillKey}
                    onChange={(event) =>
                      setDrillForm((current) => ({ ...current, drillKey: event.target.value }))
                    }
                  >
                    {drillKeys.map((key) => (
                      <option key={key} value={key}>
                        {drillLabels[key]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Drill status
                  <select
                    value={drillForm.status}
                    onChange={(event) =>
                      setDrillForm((current) => ({
                        ...current,
                        status: event.target.value as 'completed' | 'failed' | 'pending',
                      }))
                    }
                  >
                    <option value="completed">Completed</option>
                    <option value="failed">Failed</option>
                    <option value="pending">Pending</option>
                  </select>
                </label>
                <label>
                  Environment tag
                  <input
                    value={drillForm.environmentTag}
                    onChange={(event) =>
                      setDrillForm((current) => ({
                        ...current,
                        environmentTag: event.target.value,
                      }))
                    }
                  />
                </label>
                <label>
                  Commit SHA
                  <input
                    value={drillForm.commitSha}
                    onChange={(event) =>
                      setDrillForm((current) => ({ ...current, commitSha: event.target.value }))
                    }
                  />
                </label>
                <label>
                  Operator
                  <input
                    value={drillForm.operatorName}
                    onChange={(event) =>
                      setDrillForm((current) => ({ ...current, operatorName: event.target.value }))
                    }
                  />
                </label>
                <label>
                  Reviewer
                  <input
                    value={drillForm.reviewerName}
                    onChange={(event) =>
                      setDrillForm((current) => ({ ...current, reviewerName: event.target.value }))
                    }
                  />
                </label>
                <label>
                  Started at
                  <input
                    type="datetime-local"
                    value={drillForm.startedAt}
                    onChange={(event) =>
                      setDrillForm((current) => ({ ...current, startedAt: event.target.value }))
                    }
                  />
                </label>
                <label>
                  Completed at
                  <input
                    type="datetime-local"
                    value={drillForm.completedAt}
                    onChange={(event) =>
                      setDrillForm((current) => ({ ...current, completedAt: event.target.value }))
                    }
                  />
                </label>
                <label className="ops-form-full">
                  Trigger method
                  <textarea
                    value={drillForm.triggerMethod}
                    onChange={(event) =>
                      setDrillForm((current) => ({ ...current, triggerMethod: event.target.value }))
                    }
                    rows={2}
                  />
                </label>
                <label className="ops-form-full">
                  Observed state
                  <textarea
                    value={drillForm.observedState}
                    onChange={(event) =>
                      setDrillForm((current) => ({ ...current, observedState: event.target.value }))
                    }
                    rows={2}
                  />
                </label>
                <label className="ops-form-full">
                  Action taken
                  <textarea
                    value={drillForm.actionTaken}
                    onChange={(event) =>
                      setDrillForm((current) => ({ ...current, actionTaken: event.target.value }))
                    }
                    rows={2}
                  />
                </label>
                <label className="ops-form-full">
                  Recovery confirmed
                  <textarea
                    value={drillForm.recoveryConfirmed}
                    onChange={(event) =>
                      setDrillForm((current) => ({
                        ...current,
                        recoveryConfirmed: event.target.value,
                      }))
                    }
                    rows={2}
                  />
                </label>
                <label className="ops-form-full">
                  Drill evidence links
                  <input
                    value={drillForm.evidenceLinksCsv}
                    onChange={(event) =>
                      setDrillForm((current) => ({
                        ...current,
                        evidenceLinksCsv: event.target.value,
                      }))
                    }
                    placeholder="Comma-separated URLs"
                  />
                </label>
                <label className="ops-form-full">
                  Follow-up notes
                  <textarea
                    value={drillForm.followUpNotes}
                    onChange={(event) =>
                      setDrillForm((current) => ({ ...current, followUpNotes: event.target.value }))
                    }
                    rows={2}
                  />
                </label>
                <button onClick={() => void recordDrill()} disabled={actionState === 'working'}>
                  Record drill evidence
                </button>

                <div className="ops-divider" />

                <label className="ops-form-full">
                  Activation reason
                  <textarea
                    value={activationReason}
                    onChange={(event) => setActivationReason(event.target.value)}
                    rows={2}
                  />
                </label>
                <label className="ops-form-full">
                  Activation confirmation
                  <input
                    value={activationConfirmation}
                    onChange={(event) => setActivationConfirmation(event.target.value)}
                    placeholder={activationConfirmationToken}
                  />
                </label>
                <button
                  onClick={() => void activateFirstCohort()}
                  disabled={actionState === 'working'}
                >
                  Activate first cohort
                </button>

                <label>
                  Freeze target
                  <select
                    value={freezeTargetMode}
                    onChange={(event) =>
                      setFreezeTargetMode(event.target.value as 'waitlist_only' | 'pilot_paused')
                    }
                  >
                    <option value="waitlist_only">Waitlist only</option>
                    <option value="pilot_paused">Pilot paused</option>
                  </select>
                </label>
                <label className="ops-form-full">
                  Freeze reason
                  <textarea
                    value={freezeReason}
                    onChange={(event) => setFreezeReason(event.target.value)}
                    rows={2}
                  />
                </label>
                <label className="ops-form-full">
                  Freeze confirmation
                  <input
                    value={freezeConfirmation}
                    onChange={(event) => setFreezeConfirmation(event.target.value)}
                    placeholder={freezeConfirmationToken}
                  />
                </label>
                <button onClick={() => void freezePilot()} disabled={actionState === 'working'}>
                  Freeze / rollback pilot
                </button>
                <button onClick={exportEvidence} disabled={!releaseEvidence}>
                  Export release packet JSON
                </button>
                <button
                  onClick={exportDecisionSummary}
                  disabled={!releaseEvidence?.decisionSummaryMarkdown}
                >
                  Export decision summary
                </button>
                <button
                  onClick={exportBlockerLedger}
                  disabled={!releaseEvidence?.blockerLedger.length}
                >
                  Export blocker ledger
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="ops-card ops-card--wide">
          <div className="ops-card__header">
            <h2>Launch readiness</h2>
            <p className="muted">
              Go or no-go state for the active pilot, with the effective launch mode and the reasons
              behind it.
            </p>
          </div>
          {pilotHealth ? (
            <>
              <div className={`ops-note ops-note--${readinessTone(pilotHealth.readiness.status)}`}>
                <strong>
                  {pilotHealth.readiness.recommendation.replaceAll('_', ' ')} ·{' '}
                  {pilotHealth.launch.effectiveLabel}
                </strong>
                <div>{pilotHealth.readiness.reasons.join(' ') || 'Pilot readiness is green.'}</div>
              </div>
              <div className="ops-kpi-grid">
                <div className="ops-kpi">
                  <span>Region</span>
                  <strong>{pilotHealth.region.name}</strong>
                  <small>
                    {pilotHealth.region.regionKey.toUpperCase()} · raw {pilotHealth.region.mode}
                  </small>
                </div>
                <div className="ops-kpi">
                  <span>Effective launch mode</span>
                  <strong>{pilotHealth.launch.effectiveLabel}</strong>
                  <small>
                    Admissions {pilotHealth.launch.admissionsOpen ? 'open' : 'closed'} · Invites{' '}
                    {pilotHealth.launch.invitesOpen ? 'open' : 'closed'}
                  </small>
                </div>
                <div className="ops-kpi">
                  <span>Active cohort</span>
                  <strong>{pilotHealth.members.active}</strong>
                  <small>
                    {pilotHealth.members.newToday} new today ·{' '}
                    {pilotHealth.region.activeMemberCap ?? 'n/a'} cap
                  </small>
                </div>
                <div className="ops-kpi">
                  <span>Launch changes</span>
                  <strong>{pilotHealth.launch.recentChanges.length}</strong>
                  <small>
                    Most recent{' '}
                    {pilotHealth.launch.recentChanges[0]
                      ? new Date(pilotHealth.launch.recentChanges[0].createdAt).toLocaleString()
                      : 'n/a'}
                  </small>
                </div>
                <div className="ops-kpi">
                  <span>Live smoke</span>
                  <strong>
                    {pilotHealth.operations.smoke.latest?.recommendation.replaceAll('_', ' ') ??
                      'unrecorded'}
                  </strong>
                  <small>
                    {pilotHealth.operations.smoke.latest
                      ? `Recorded ${new Date(pilotHealth.operations.smoke.latest.recordedAt).toLocaleString()}`
                      : 'No signoff record yet'}
                  </small>
                </div>
                <div className={`ops-kpi ops-kpi--${releasePostureTone(launchPosture?.status)}`}>
                  <span>Launch posture</span>
                  <strong>{formatStatusLabel(launchPosture?.status)}</strong>
                  <small>{launchPosture?.reason ?? 'No persisted launch posture yet'}</small>
                </div>
                <div className="ops-kpi">
                  <span>Worker / cron</span>
                  <strong>
                    {pilotHealth.operations.worker.status} / {pilotHealth.operations.cron.status}
                  </strong>
                  <small>
                    Backlog {pilotHealth.operations.worker.unpublishedCount} ·{' '}
                    {pilotHealth.operations.cron.tasks.length} cron tasks
                  </small>
                </div>
              </div>
              {pilotHealth.launch.reasons.length ? (
                <div className="ops-note">
                  Launch controls: {pilotHealth.launch.reasons.join(' ')}
                </div>
              ) : null}
              {pilotHealth.region.fallbackMessage ? (
                <div className="ops-note">
                  Fallback message: {pilotHealth.region.fallbackMessage}
                </div>
              ) : null}
              {activationGate && !activationGate.allowed ? (
                <div className="ops-note ops-note--alert">
                  Cohort activation is blocked: {activationGate.blockers.join(' ')}
                </div>
              ) : null}
              {releaseEvidence?.decisionSummaryMarkdown ? (
                <div className="ops-note">
                  Decision summary ready for export from the latest managed runner packet.
                </div>
              ) : null}
              {pilotHealth.launch.activationStartedAt ? (
                <div className="ops-note">
                  Cohort watch window started{' '}
                  {new Date(pilotHealth.launch.activationStartedAt).toLocaleString()}
                </div>
              ) : null}
              <div className="ops-note">
                Snapshot generated {new Date(pilotHealth.generatedAt).toLocaleString()}
              </div>
              {pilotHealthAlertCards.length ? (
                <div className="ops-kpi-grid">{pilotHealthAlertCards}</div>
              ) : null}
            </>
          ) : (
            <p className="muted">Pilot health is not available yet.</p>
          )}
        </div>

        <div className="ops-card ops-card--wide">
          <div className="ops-card__header">
            <h2>Release signoff and background jobs</h2>
            <p className="muted">
              Last live signoff result, worker backlog, and cron freshness from the same surface.
            </p>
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
                <div
                  className={`ops-kpi ops-kpi--${readinessTone(pilotHealth.operations.smoke.status)}`}
                >
                  <span>Latest signoff</span>
                  <strong>
                    {formatStatusLabel(
                      latestSignoff?.authoritativeOutcome ??
                        latestSignoff?.recommendation ??
                        'missing',
                    )}
                  </strong>
                  <small>
                    {latestSignoff?.reviewer
                      ? `${latestSignoff.reviewer} · ${new Date(latestSignoff.recordedAt).toLocaleString()}`
                      : 'No live signoff on record'}
                  </small>
                </div>
                <div className="ops-kpi">
                  <span>Worker backlog</span>
                  <strong>{pilotHealth.operations.worker.unpublishedCount}</strong>
                  <small>
                    {pilotHealth.operations.worker.failedCount} failed · oldest{' '}
                    {pilotHealth.operations.worker.oldestUnpublishedAgeMinutes ?? 'n/a'} min
                  </small>
                </div>
                <div className="ops-kpi">
                  <span>Latest health capture</span>
                  <strong>
                    {latestHealthCapture
                      ? new Date(latestHealthCapture.capturedAt).toLocaleString()
                      : 'missing'}
                  </strong>
                  <small>
                    {latestHealthCapture
                      ? `${latestHealthCapture.freshnessWindowMinutes} min freshness · ${latestHealthCapture.pilotReadiness.recommendation.replaceAll('_', ' ')} · ${latestHealthCapture.backendHealth.commitSha ?? 'no commit'}`
                      : 'No protected live health capture on record'}
                  </small>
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
                  <tbody>
                    {cronRows.length ? (
                      cronRows
                    ) : (
                      <tr>
                        <td colSpan={6}>No cron health yet.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {latestSignoff ? (
                <>
                  <div className="ops-note">
                    Signoff commit {latestSignoff.commitSha} · migration{' '}
                    {latestSignoff.migrationVersion} · {latestSignoff.environmentLabel}
                  </div>
                  <div className="ops-note">
                    Managed runner {latestSignoff.managedRunner?.runnerType ?? 'local'} · workflow{' '}
                    {latestSignoff.managedRunner?.workflowName ?? 'n/a'} · run mode{' '}
                    {latestSignoff.releaseMetadata?.dryRun ? 'dry-run' : 'live'} · run{' '}
                    {latestSignoff.managedRunner?.workflowRunUrl ??
                      latestSignoff.releaseMetadata?.workflowRunUrl ??
                      'n/a'}
                  </div>
                  <div
                    className={`ops-note ops-note--${releasePostureTone(launchPosture?.status)}`}
                  >
                    Authoritative outcome {formatStatusLabel(latestSignoff.authoritativeOutcome)} ·
                    launch posture {formatStatusLabel(launchPosture?.status)} · activation{' '}
                    {activationGate?.allowed ? 'eligible' : 'blocked'}
                  </div>
                  <div className="ops-note">
                    Attested by {latestSignoff.attestation.operatorName} · approved by{' '}
                    {latestSignoff.attestation.approverName} · expected{' '}
                    {latestSignoff.attestation.expectedLaunchMode} · observed{' '}
                    {latestSignoff.attestation.observedLaunchMode ?? 'n/a'}
                  </div>
                  <div className="ops-note">
                    Attestation commit {latestSignoff.attestation.commitSha} · API{' '}
                    {latestSignoff.attestation.apiUrlUsed ?? 'n/a'} · Web{' '}
                    {latestSignoff.attestation.webUrlUsed ?? 'n/a'}
                  </div>
                  {latestSignoff.releaseMetadata ? (
                    <div className="ops-note">
                      Release metadata SHA {latestSignoff.releaseMetadata.releaseSha} · env{' '}
                      {latestSignoff.releaseMetadata.environmentLabel} · workflow{' '}
                      {latestSignoff.releaseMetadata.workflowRunId ?? 'n/a'} · source{' '}
                      {latestSignoff.releaseMetadata.source}
                    </div>
                  ) : null}
                  {latestSignoff.liveEvidence ? (
                    <div className="ops-note">
                      Evidence source {latestSignoff.liveEvidence.attestationSource} /{' '}
                      {latestSignoff.liveEvidence.drillSource} · health capture{' '}
                      {latestSignoff.liveEvidence.healthCaptureRecordedAt
                        ? new Date(
                            latestSignoff.liveEvidence.healthCaptureRecordedAt,
                          ).toLocaleString()
                        : 'missing'}
                    </div>
                  ) : null}
                  {releaseEvidence?.blockerLedger.length ? (
                    <div className="ops-note ops-note--alert">
                      Blocker ledger: {releaseEvidence.blockerLedger.join(' ')}
                    </div>
                  ) : null}
                  {latestHealthCapture ? (
                    <div className="ops-note">
                      Protected health snapshot{' '}
                      {new Date(latestHealthCapture.capturedAt).toLocaleString()} · backend{' '}
                      {latestHealthCapture.backendHealth.commitSha ?? 'unknown'} · readiness{' '}
                      {latestHealthCapture.protectedHealth.readinessStatus} · source{' '}
                      {latestHealthCapture.releaseMetadata?.source ?? 'unknown'}
                    </div>
                  ) : null}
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
                      <tbody>
                        {manualCheckRows.length ? (
                          manualCheckRows
                        ) : (
                          <tr>
                            <td colSpan={4}>No manual checks recorded.</td>
                          </tr>
                        )}
                      </tbody>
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
            <p className="muted">
              First-cohort gate state, required drill coverage, and recent invite batches.
            </p>
          </div>
          {pilotHealth ? (
            <>
              <div
                className={`ops-note ops-note--${pilotHealth.cohort.activationGate.allowed ? 'healthy' : 'alert'}`}
              >
                <strong>
                  {activationGate?.allowed
                    ? 'Cohort activation allowed'
                    : 'Cohort activation blocked'}
                </strong>
                <div>
                  {activationGate?.allowed
                    ? `Batch limit ${pilotHealth.cohort.maxBatchInvites} · target cohort ${pilotHealth.cohort.currentTargetSize}`
                    : activationGate?.blockers.join(' ')}
                </div>
              </div>
              <div className="ops-kpi-grid">
                <div className="ops-kpi">
                  <span>Required drills</span>
                  <strong>
                    {drillSummary?.completed ?? 0}/{drillSummary?.totalRequired ?? 0}
                  </strong>
                  <small>
                    {drillSummary?.failed ?? 0} failed · {drillSummary?.missing.length ?? 0} missing
                    · {drillSummary?.stale?.length ?? 0} stale
                  </small>
                </div>
                <div className="ops-kpi">
                  <span>Invite batch limit</span>
                  <strong>{pilotHealth.cohort.maxBatchInvites}</strong>
                  <small>Current cohort target {pilotHealth.cohort.currentTargetSize}</small>
                </div>
                <div className="ops-kpi">
                  <span>Gate freshness</span>
                  <strong>{activationGate?.healthFreshnessMinutes ?? 'n/a'} min</strong>
                  <small>
                    Signoff stale after {activationGate?.staleAfterHours ?? 'n/a'}h · drills{' '}
                    {activationGate?.requiredDrillMaxAgeHours ?? 'n/a'}h
                  </small>
                </div>
                <div className="ops-kpi">
                  <span>Recent invite batches</span>
                  <strong>{pilotHealth.cohort.recentBatches.length}</strong>
                  <small>
                    {pilotHealth.cohort.recentBatches[0]
                      ? `Latest ${new Date(pilotHealth.cohort.recentBatches[0].createdAt).toLocaleString()}`
                      : 'No invite batches yet'}
                  </small>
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
                  <tbody>
                    {drillRows.length ? (
                      drillRows
                    ) : (
                      <tr>
                        <td colSpan={5}>No drill evidence recorded yet.</td>
                      </tr>
                    )}
                  </tbody>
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
                  <tbody>
                    {cohortBatchRows.length ? (
                      cohortBatchRows
                    ) : (
                      <tr>
                        <td colSpan={5}>No invite batches recorded yet.</td>
                      </tr>
                    )}
                  </tbody>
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
            <p className="muted">
              Post-activation watch window and explicit freeze thresholds for the first cohort.
            </p>
          </div>
          {pilotHealth ? (
            <>
              <div
                className={`ops-note ops-note--${pilotHealth.watchMode.freezeRecommended ? 'alert' : 'healthy'}`}
              >
                <strong>{pilotHealth.watchMode.currentWindow.replaceAll('_', ' ')}</strong>
                <div>
                  {pilotHealth.watchMode.freezeRecommended
                    ? 'Freeze is recommended because at least one abort threshold is red.'
                    : 'No abort threshold is red right now.'}
                </div>
              </div>
              <div className="ops-note">
                Owners: launch {pilotHealth.watchMode.ownerFields.launchOwner ?? 'unassigned'} ·
                moderation {pilotHealth.watchMode.ownerFields.moderationOwner ?? 'unassigned'} ·
                privacy {pilotHealth.watchMode.ownerFields.privacyOwner ?? 'unassigned'}
              </div>
              <div className="ops-note">
                Latest activation{' '}
                {releaseEvidence?.latestActivation
                  ? new Date(releaseEvidence.latestActivation.recordedAt).toLocaleString()
                  : 'none'}{' '}
                · latest freeze{' '}
                {releaseEvidence?.latestFreeze
                  ? new Date(releaseEvidence.latestFreeze.recordedAt).toLocaleString()
                  : 'none'}
              </div>
              {watchAbortCards.length ? (
                <div className="ops-kpi-grid">{watchAbortCards}</div>
              ) : null}
            </>
          ) : (
            <p className="muted">Watch mode is not available yet.</p>
          )}
        </div>

        <div className="ops-card ops-card--wide">
          <div className="ops-card__header">
            <h2>Pilot KPIs</h2>
            <p className="muted">
              24h and 7d rollups for admissions, verification, reporting, and privacy demand.
            </p>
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
                {kpiRows.length ? (
                  kpiRows.map((row) => (
                    <tr key={row.label}>
                      <td>{row.label}</td>
                      <td>{row.last24h}</td>
                      <td>{row.last7d}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={3}>No KPI data yet.</td>
                  </tr>
                )}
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
                <small>
                  {pilotHealth.verificationFunnel.phoneVerified} phone verified ·{' '}
                  {pilotHealth.verificationFunnel.rcfaCompleted} RCFA complete
                </small>
              </div>
              <div className="ops-kpi">
                <span>Moderation queue</span>
                <strong>{pilotHealth.moderation.openCases}</strong>
                <small>
                  {pilotHealth.moderation.urgentCases} urgent · median age{' '}
                  {pilotHealth.moderation.medianOpenCaseAgeHours ?? 'n/a'} h
                </small>
              </div>
              <div className="ops-kpi">
                <span>Reports escalated</span>
                <strong>{pilotHealth.moderation.reportsEscalated24h}</strong>
                <small>
                  {pilotHealth.moderation.reportsEscalated7d} in last 7 days ·{' '}
                  {pilotHealth.moderation.slaBreaches} SLA breaches
                </small>
              </div>
              <div className="ops-kpi">
                <span>Concierge load</span>
                <strong>{pilotHealth.concierge.userMessages24h}</strong>
                <small>
                  {pilotHealth.concierge.backlogThreads} backlog threads · avg{' '}
                  {pilotHealth.concierge.averageLatencyMs24h ?? 'n/a'} ms
                </small>
              </div>
              <div className="ops-kpi">
                <span>Trust modes needing humans</span>
                <strong>{pilotHealth.trustSummary.manualReviewOnly}</strong>
                <small>
                  {pilotHealth.trustSummary.degraded} degraded · {pilotHealth.trustSummary.disabled}{' '}
                  disabled
                </small>
              </div>
              <div className="ops-kpi">
                <span>Retention backlog</span>
                <strong>
                  {pilotHealth.privacy.dueCounts.exportsDue +
                    pilotHealth.privacy.dueCounts.pendingDeletionRequests}
                </strong>
                <small>
                  {pilotHealth.privacy.dueCounts.readyExports} ready exports ·{' '}
                  {pilotHealth.privacy.dueCounts.blockedDeletionRequests} blocked deletions
                </small>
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
              <tbody>
                {trustRows.length ? (
                  trustRows
                ) : (
                  <tr>
                    <td colSpan={6}>No trust registry data yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="ops-card ops-card--wide">
          <div className="ops-card__header">
            <h2>Launch control audit</h2>
            <p className="muted">
              Recent launch-control changes with the effective state that operators actually
              created.
            </p>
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
              <tbody>
                {launchChangeRows.length ? (
                  launchChangeRows
                ) : (
                  <tr>
                    <td colSpan={5}>No launch-control changes recorded yet.</td>
                  </tr>
                )}
              </tbody>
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
                <strong>
                  {latestMatchOps.successfulDatesPer100VerifiedActiveUsers?.toFixed(2) ?? 'n/a'}
                </strong>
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
          {matchOpsAlertCards.length ? (
            <div className="ops-kpi-grid">{matchOpsAlertCards}</div>
          ) : null}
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
              <tbody>
                {matchTrendRows.length ? (
                  matchTrendRows
                ) : (
                  <tr>
                    <td colSpan={8}>No trend data yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="ops-card ops-card--wide">
          <div className="ops-card__header">
            <h2>Ranking rollout</h2>
            <p className="muted">
              Experiment status, RCFA gating, and the canonical backend spine.
            </p>
          </div>
          <div className="ops-kpi-grid">
            <div className="ops-kpi">
              <span>Experiment key</span>
              <strong>{rankingRollout?.key ?? 'n/a'}</strong>
            </div>
            <div className="ops-kpi">
              <span>Experiment active</span>
              <strong>{rankingRollout?.experiment?.active ? 'Yes' : 'No'}</strong>
            </div>
            <div className="ops-kpi">
              <span>RCFA ranking env flag</span>
              <strong>
                {rankingRollout?.featureFlags.rcfaMatchRankingEnabled ? 'On' : 'Experiment only'}
              </strong>
            </div>
            <div className="ops-kpi">
              <span>RCFA explanations</span>
              <strong>{rankingRollout?.featureFlags.rcfaExplanationsEnabled ? 'On' : 'Off'}</strong>
            </div>
            <div className="ops-kpi">
              <span>Canonical backend</span>
              <strong>{rankingRollout?.canonicalBackend.service ?? 'apps/backend'}</strong>
            </div>
            <div className="ops-kpi">
              <span>Legacy surface</span>
              <strong>{rankingRollout?.canonicalBackend.legacyService ?? 'packages/api'}</strong>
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
              <tbody>
                {rolloutAllocationRows.length ? (
                  rolloutAllocationRows
                ) : (
                  <tr>
                    <td colSpan={6}>No rollout configured.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="ops-card ops-card--wide">
          <div className="ops-card__header">
            <h2>Journey experiment readout</h2>
            <p className="muted">
              Operator-only assignment, exposure, and outcome context for shipped journey decisions.
            </p>
          </div>
          {journeyExperimentReadout ? (
            <>
              <div className="ops-kpi-grid">
                <div className="ops-kpi">
                  <span>Experiment flag</span>
                  <strong>{journeyExperimentReadout.featureEnabled ? 'On' : 'Off'}</strong>
                </div>
                <div className="ops-kpi">
                  <span>Registered experiments</span>
                  <strong>{journeyExperimentReadout.totals.experiments}</strong>
                  <small>{journeyExperimentReadout.totals.active} active right now</small>
                </div>
                <div className="ops-kpi">
                  <span>Assignments</span>
                  <strong>{journeyExperimentReadout.totals.assignments}</strong>
                </div>
                <div className="ops-kpi">
                  <span>Exposures</span>
                  <strong>{journeyExperimentReadout.totals.exposures}</strong>
                </div>
                <div className="ops-kpi">
                  <span>Outcomes</span>
                  <strong>{journeyExperimentReadout.totals.outcomes}</strong>
                </div>
                <div className="ops-kpi">
                  <span>Latest refresh</span>
                  <strong>{new Date(journeyExperimentReadout.generatedAt).toLocaleString()}</strong>
                </div>
              </div>

              <div className="ops-note">
                Internal-only readout. Treat variants as decision context for operator judgment, not
                member-facing rationale, public scores, or automation triggers.
              </div>

              <div className="ops-table-wrapper">
                <table className="ops-table">
                  <thead>
                    <tr>
                      <th>Experiment</th>
                      <th>Status</th>
                      <th>Variants</th>
                      <th>Assignments</th>
                      <th>Exposures</th>
                      <th>Outcomes</th>
                      <th>Latest signal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {journeyExperimentRows.length ? (
                      journeyExperimentRows
                    ) : (
                      <tr>
                        <td colSpan={7}>No journey experiment readout available yet.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <p className="muted">No journey experiment readout loaded yet.</p>
          )}
        </div>

        <div className="ops-card ops-card--wide">
          <div className="ops-card__header">
            <h2>Chemistry rerank evaluation</h2>
            <p className="muted">
              Internal-only guardrails and outcome readouts for the bounded chemistry assist.
            </p>
          </div>
          {chemistryEvaluation ? (
            <>
              <div className="ops-kpi-grid">
                <div className="ops-kpi">
                  <span>Experiment key</span>
                  <strong>{chemistryEvaluation.key}</strong>
                </div>
                <div className="ops-kpi">
                  <span>Feature flag</span>
                  <strong>{chemistryEvaluation.featureEnabled ? 'On' : 'Off'}</strong>
                </div>
                <div className="ops-kpi">
                  <span>Experiment active</span>
                  <strong>{chemistryEvaluation.experiment?.active ? 'Yes' : 'No'}</strong>
                </div>
                <div className="ops-kpi">
                  <span>Cached slates</span>
                  <strong>{chemistryEvaluation.slateSummary.totalSlates}</strong>
                  <small>
                    {chemistryEvaluation.slateSummary.totalCandidates} candidates ·{' '}
                    {chemistryEvaluation.slateSummary.summarizedCandidates} summarized
                  </small>
                </div>
                <div className="ops-kpi">
                  <span>Eligible candidates</span>
                  <strong>{chemistryEvaluation.slateSummary.eligible}</strong>
                  <small>
                    {chemistryEvaluation.slateSummary.applied} applied ·{' '}
                    {chemistryEvaluation.slateSummary.suppressed} held baseline
                  </small>
                </div>
                <div className="ops-kpi">
                  <span>Inactive / no signal</span>
                  <strong>{chemistryEvaluation.slateSummary.inactive}</strong>
                  <small>
                    Trust, consent, or chemistry readiness kept baseline ordering intact
                  </small>
                </div>
                <div className="ops-kpi">
                  <span>Applied within eligible</span>
                  <strong>
                    {formatPercent(chemistryEvaluation.slateSummary.applicationRateWithinEligible)}
                  </strong>
                  <small>
                    {chemistryEvaluation.slateSummary.missingCandidateSummaries} cached candidates
                    without a safe chemistry summary
                  </small>
                </div>
              </div>

              <div className="ops-note">
                Chemistry stays optional, additive, bounded, and private. These diagnostics use
                cached member-safe slate summaries plus experiment telemetry only; they do not
                expose raw chemistry vectors, numeric chemistry scores, or counterpart-only detail.
              </div>

              <div className="ops-kpi-grid">
                <div className="ops-kpi">
                  <span>Top rerank window</span>
                  <strong>{chemistryEvaluation.tuning.topWindowSize}</strong>
                </div>
                <div className="ops-kpi">
                  <span>Score delta window</span>
                  <strong>{chemistryEvaluation.tuning.scoreDeltaWindow}</strong>
                </div>
                <div className="ops-kpi">
                  <span>Stale after</span>
                  <strong>{chemistryEvaluation.tuning.staleAfterDays} days</strong>
                </div>
                <div className="ops-kpi">
                  <span>Confidence floor</span>
                  <strong>{chemistryEvaluation.tuning.minConfidenceForRerank}</strong>
                </div>
                <div className="ops-kpi">
                  <span>High-confidence threshold</span>
                  <strong>{chemistryEvaluation.tuning.highConfidenceThreshold}</strong>
                </div>
                <div className="ops-kpi">
                  <span>Max boost band</span>
                  <strong>{chemistryEvaluation.tuning.mediumBoost}</strong>
                  <small>
                    Small {chemistryEvaluation.tuning.smallBoost} @{' '}
                    {chemistryEvaluation.tuning.smallBoostScoreThreshold} · medium @{' '}
                    {chemistryEvaluation.tuning.mediumBoostScoreThreshold}
                  </small>
                </div>
              </div>

              <div className="ops-form-grid">
                <div className="ops-form-panel">
                  <h3>Safe reason breakdown</h3>
                  <div className="ops-table-wrapper">
                    <table className="ops-table">
                      <thead>
                        <tr>
                          <th>Reason</th>
                          <th>Count</th>
                          <th>Share</th>
                        </tr>
                      </thead>
                      <tbody>
                        {chemistryReasonRows.length ? (
                          chemistryReasonRows
                        ) : (
                          <tr>
                            <td colSpan={3}>No chemistry summaries yet.</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="ops-form-panel">
                  <h3>Confidence bucket breakdown</h3>
                  <div className="ops-table-wrapper">
                    <table className="ops-table">
                      <thead>
                        <tr>
                          <th>Bucket</th>
                          <th>Count</th>
                          <th>Share</th>
                        </tr>
                      </thead>
                      <tbody>
                        {chemistryConfidenceRows.length ? (
                          chemistryConfidenceRows
                        ) : (
                          <tr>
                            <td colSpan={3}>No chemistry summaries yet.</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="ops-form-panel">
                  <h3>Boost-band breakdown</h3>
                  <div className="ops-table-wrapper">
                    <table className="ops-table">
                      <thead>
                        <tr>
                          <th>Boost band</th>
                          <th>Count</th>
                          <th>Share</th>
                        </tr>
                      </thead>
                      <tbody>
                        {chemistryBoostRows.length ? (
                          chemistryBoostRows
                        ) : (
                          <tr>
                            <td colSpan={3}>No chemistry summaries yet.</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <div className="ops-table-wrapper">
                <table className="ops-table">
                  <thead>
                    <tr>
                      <th>Variant</th>
                      <th>Assignments</th>
                      <th>Exposures</th>
                      <th>{formatChemistryOutcomeLabel('chemistry_rerank.applied')}</th>
                      <th>{formatChemistryOutcomeLabel('chemistry_rerank.match_opened')}</th>
                      <th>{formatChemistryOutcomeLabel('chemistry_rerank.chat_started')}</th>
                      <th>{formatChemistryOutcomeLabel('chemistry_rerank.plan_ready')}</th>
                      <th>{formatChemistryOutcomeLabel('chemistry_rerank.plan_confirmed')}</th>
                      <th>
                        {formatChemistryOutcomeLabel('chemistry_rerank.follow_through_positive')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {chemistryVariantRows.length ? (
                      chemistryVariantRows
                    ) : (
                      <tr>
                        <td colSpan={9}>No chemistry experiment activity yet.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <p className="muted">Chemistry diagnostics are not available yet.</p>
          )}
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
              <tbody>
                {stakesRows.length ? (
                  stakesRows
                ) : (
                  <tr>
                    <td colSpan={6}>No active stakes.</td>
                  </tr>
                )}
              </tbody>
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
                {membershipRows.length ? (
                  membershipRows
                ) : (
                  <tr>
                    <td colSpan={4}>No past-due users.</td>
                  </tr>
                )}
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
                {identityRows.length ? (
                  identityRows
                ) : (
                  <tr>
                    <td colSpan={5}>No users found.</td>
                  </tr>
                )}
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
  .ops-card button { padding: 0.55rem 0.9rem; border-radius: 8px; border: 1px solid #d1d5db; background: #111827; color: #fff; cursor: pointer; }
  .ops-card button:disabled, .ops-actions button:disabled { opacity: 0.65; cursor: not-allowed; }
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
  .ops-form-grid { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); }
  .ops-form-panel { border: 1px solid #e5e7eb; border-radius: 10px; padding: 0.85rem; display: grid; gap: 0.75rem; }
  .ops-form-panel h3 { margin: 0; }
  .ops-form { display: grid; gap: 0.75rem; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); }
  .ops-form label { display: grid; gap: 0.3rem; font-size: 0.85rem; color: #374151; }
  .ops-form input, .ops-form textarea, .ops-form select { width: 100%; border: 1px solid #d1d5db; border-radius: 8px; padding: 0.45rem 0.55rem; font: inherit; }
  .ops-form textarea { resize: vertical; }
  .ops-form-full { grid-column: 1 / -1; }
  .ops-checklist { display: grid; gap: 0.4rem; }
  .ops-checkbox { display: flex !important; align-items: center; gap: 0.5rem; }
  .ops-checkbox input { width: auto; }
  .ops-divider { grid-column: 1 / -1; height: 1px; background: #e5e7eb; margin: 0.25rem 0; }
  .ops-table-wrapper { overflow-x: auto; }
  .ops-table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
  .ops-table th, .ops-table td { padding: 0.45rem 0.35rem; border-bottom: 1px solid #e5e7eb; text-align: left; }
  .ops-error { border: 1px solid #fecdd3; background: #fff1f2; color: #b91c1c; padding: 0.75rem 1rem; border-radius: 10px; }
`;
