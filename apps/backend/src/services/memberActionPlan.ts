import {
  buildRelationshipProfileSummary,
  extractRcfaHighlights,
  type RelationshipBehaviorSignals,
  type RelationshipProfileInput,
  type RelationshipProfileSummary,
  type SnapshotSummaryLike,
} from "./relationshipProfile";
import {
  buildDashboardNextBestActions,
  type DashboardNextBestAction,
} from "./dashboardOperator";

type IntakeStatus = "not_started" | "in_progress" | "submitted";
type MembershipTier = "FREE_CORE" | "FOUNDING" | "MEMBER";

type MatchItemLike = {
  matchId: string;
  partnerId: string | null;
  partnerName: string;
  status: string;
  introWindowClosed: boolean;
  unread: boolean;
  lastMessage: {
    id: string;
    text: string;
    createdAt: string;
  } | null;
};

export type MemberActionPlanInput = {
  intakeStatus: IntakeStatus;
  profileReadinessPercent: number;
  membershipTier: MembershipTier;
  profile: {
    displayName: string | null;
    hasBio: boolean;
    photoCount: number;
    photoLimit: number;
  };
  snapshotSummary: SnapshotSummaryLike;
  verification: {
    phoneVerified: boolean;
    selfieStatus: string;
    faceCheckStatus?: string | null;
  };
  rcfa: {
    status: string;
    interpretability: "INTERPRETABLE" | "CAUTION" | "NOT_INTERPRETABLE" | null;
    dataQualityScore: number | null;
    profileSummary?: unknown;
  };
  chemistry: {
    status: string;
    hasInsights: boolean;
    tagCount: number;
  };
  counts: {
    unreadMessages: number;
    newMatches: number;
  };
  matches: MatchItemLike[];
  dateStakes: {
    pendingCount: number;
    activeCount: number;
  };
  behavior: RelationshipBehaviorSignals;
};

export type MemberActionPlan = {
  relationshipProfile: RelationshipProfileSummary;
  nextBestActions: DashboardNextBestAction[];
};

export function buildMemberActionPlan(input: MemberActionPlanInput): MemberActionPlan {
  const relationshipProfileInput: RelationshipProfileInput = {
    profileReadinessPercent: input.profileReadinessPercent,
    intakeStatus: input.intakeStatus,
    membershipTier: input.membershipTier,
    snapshotSummary: input.snapshotSummary,
    verification: input.verification,
    chemistry: {
      status: input.chemistry.status,
      hasInsights: input.chemistry.hasInsights,
      tagCount: input.chemistry.tagCount,
    },
    rcfa: {
      status: input.rcfa.status,
      interpretability: input.rcfa.interpretability,
      dataQualityScore: input.rcfa.dataQualityScore,
      highlights: extractRcfaHighlights(input.rcfa.profileSummary ?? null),
    },
    behavior: input.behavior,
  };

  const relationshipProfile = buildRelationshipProfileSummary(relationshipProfileInput);
  const nextBestActions = buildDashboardNextBestActions({
    intakeStatus: input.intakeStatus,
    profileReadinessPercent: input.profileReadinessPercent,
    membershipTier: input.membershipTier,
    profile: input.profile,
    snapshotSummary: input.snapshotSummary,
    verification: input.verification,
    rcfa: {
      status: input.rcfa.status,
      interpretability: input.rcfa.interpretability,
      dataQualityScore: input.rcfa.dataQualityScore,
    },
    chemistry: {
      status: input.chemistry.status,
      hasInsights: input.chemistry.hasInsights,
    },
    counts: input.counts,
    matches: input.matches,
    dateStakes: input.dateStakes,
    relationshipProfile,
  });

  return {
    relationshipProfile,
    nextBestActions,
  };
}

export function buildMemberOperatorContext(params: {
  actionPlan: MemberActionPlan;
  counts: MemberActionPlanInput["counts"];
  dateStakes: MemberActionPlanInput["dateStakes"];
  selectedActionKey?: string | null;
}): Record<string, unknown> {
  const selectedAction =
    params.selectedActionKey == null
      ? null
      : params.actionPlan.nextBestActions.find((action) => action.key === params.selectedActionKey) ?? null;

  return {
    nextBestActions: params.actionPlan.nextBestActions.slice(0, 3).map((action) => ({
      key: action.key,
      title: action.title,
      detail: action.detail,
      conciergeMode: action.conciergeMode,
      ctaPath: action.ctaPath,
    })),
    selectedAction: selectedAction
      ? {
          key: selectedAction.key,
          title: selectedAction.title,
          detail: selectedAction.detail,
          conciergeMode: selectedAction.conciergeMode,
        }
      : null,
    relationshipProfile: {
      band: params.actionPlan.relationshipProfile.band,
      overallScore: params.actionPlan.relationshipProfile.overallScore,
      trustScore: params.actionPlan.relationshipProfile.trustScore,
      outcomeScore: params.actionPlan.relationshipProfile.outcomeScore,
      summaryBullets: params.actionPlan.relationshipProfile.summaryBullets.slice(0, 3),
    },
    queue: params.counts,
    dateStakes: params.dateStakes,
  };
}
