import { type ConciergeAction, type Prisma } from '../prismaClient';
import { prisma } from '../db/prisma';
import { type JourneyExperimentKey } from '../domain/experiments/journeyExperiments';
import {
  buildConciergeOperatorContext,
  buildConciergeSnapshotSummary,
  deriveConciergeDisplayName,
  type ConciergeSnapshotSummary,
} from './conciergeOperatorContext';
import {
  deriveWarmIntroResolutionSnapshot,
  getWarmIntroMemberState,
  pickActiveConciergeAction,
  pickCurrentGuidedNudgeAction,
  serializeGuidedNudge,
  serializeConciergeAction,
  serializeConciergeActionSummary,
  serializeConciergeActionTimeline,
  serializeWarmIntroPacket,
  type ConciergeActionRecord,
  type ConciergeActionSummary,
  type ConciergeActionTimelineEvent,
  type GuidedNudgeRecord,
  type WarmIntroMemberLifecycleStatus,
  type WarmIntroResolutionStatus,
  type WarmIntroMemberSide,
  type WarmIntroPacketRecord,
  WARM_INTRO_ACTION_TYPE,
} from './conciergeActionLog';
import { resolveMembershipTier } from './membershipTier';
import {
  parseChemistryRerankSummariesFromMatchSlate,
  type ChemistryRerankBoostBand,
  type ChemistryRerankMemberReasonCode,
} from './chemistryRerank';
import { buildPlanResponseLoopSummary, type PlanResponseLoopSummary } from './planResponseLoop';
import { buildDateDayLoopSummary, type DateDayLoopSummary } from './dateDayLoop';
import {
  buildOutcomeResolutionLoopSummary,
  type OutcomeResolutionLoopSummary,
} from './outcomeResolutionLoop';
import {
  buildOutcomeAlignmentLoopSummary,
  type OutcomeAlignmentLoopSummary,
} from './outcomeAlignmentLoop';
import { buildNextStepLoopSummary, type NextStepLoopSummary } from './nextStepAlignmentLoop';
import {
  buildMatchFollowThroughSummary,
  buildMemberFollowThroughSummary,
  type FollowThroughMatchContext,
  type FollowThroughQueueBucket,
  type MatchFollowThroughSummary,
  type MemberFollowThroughSummary,
} from './followThroughSummary';
import {
  loadJourneyExperimentActivitySummaries,
  type JourneyExperimentActivitySummary,
} from './journeyExperimentService';
import { isPhoneVerified } from './phoneVerificationState';

type WorkspaceParams = {
  memberId?: string | null;
  matchId?: string | null;
  viewerAdminId?: string | null;
};

type ConciergeActionQueueBucket = ConciergeAction['status'];
type ConciergeQueueBucket = FollowThroughQueueBucket | ConciergeActionQueueBucket;
type ConciergeQueuePriority = 'light' | 'normal' | 'high';

type ConciergeQueueState = {
  bucket: ConciergeQueueBucket;
  priority: ConciergeQueuePriority;
  reasonSummary: string;
  lastTouchedAt: string | null;
  latestAction: ConciergeActionSummary | null;
  actionCount: number;
};

type ConciergeBucketCounts = Record<ConciergeQueueBucket, number>;

type ConciergeQueueCoverage = {
  totalCandidateMatches: number;
  scannedMatches: number;
  returnedMatches: number;
  returnedMembers: number;
  scanLimit: number;
  matchReturnLimit: number;
  memberReturnLimit: number;
  scanTruncated: boolean;
  returnTruncated: boolean;
};

const MATCH_JOURNEY_EXPERIMENT_KEYS: JourneyExperimentKey[] = [
  'warm_intro_guidance_v1',
  'conversation_reengagement_v1',
  'proposal_assist_v1',
  'chemistry_rerank_v1',
];

type WarmIntroLoopStatus =
  | Exclude<WarmIntroResolutionStatus, 'intro_help_requested'>
  | 'concierge_help_requested';

type WarmIntroLoopMemberState = {
  memberId: string;
  memberName: string;
  memberSide: WarmIntroMemberSide;
  lifecycleStatus: WarmIntroMemberLifecycleStatus;
  responseIntent: 'interested' | 'need_help' | 'not_now' | 'pass' | null;
  viewedAt: string | null;
  respondedAt: string | null;
};

function buildAdminJourneyExperimentSummaries(params: {
  userIds: string[];
  labelByUserId: Map<string, string>;
  activityByUserId: Map<string, JourneyExperimentActivitySummary[]>;
}): AdminJourneyExperimentSummary[] {
  return params.userIds.flatMap((userId) =>
    (params.activityByUserId.get(userId) ?? []).map((entry) => ({
      userId,
      userLabel: params.labelByUserId.get(userId) ?? 'Member',
      key: entry.key,
      variant: entry.variant,
      memberVisible: entry.memberVisible,
      copyFamily: entry.copyFamily,
      latestExposureSurface: entry.latestExposureSurface,
      latestExposureAt: entry.latestExposureAt,
      latestOutcomeType: entry.latestOutcomeType,
      latestOutcomeAt: entry.latestOutcomeAt,
    })),
  );
}

type WarmIntroLoopSummary = {
  packetId: string;
  status: WarmIntroLoopStatus;
  label: string;
  summary: string;
  createdAt: string;
  surfacedAt: string;
  latestResponseAt: string | null;
  memberStates: WarmIntroLoopMemberState[];
  conversionSignals: string[];
  waitingOnMemberIds: string[];
  mutualInterest: boolean;
  openerReady: boolean;
  openerSentOrChatStarted: boolean;
  conversationStartedAt: string | null;
};

type ConciergeTargetActionPanel = {
  targetType: 'member' | 'match';
  targetId: string | null;
  latestAction: ConciergeActionRecord | null;
  activeAction: ConciergeActionRecord | null;
  history: ConciergeActionRecord[];
  timeline: ConciergeActionTimelineEvent[];
};

type AdminJourneyExperimentSummary = {
  userId: string;
  userLabel: string;
  key: JourneyExperimentKey;
  variant: string;
  memberVisible: boolean;
  copyFamily: string | null;
  latestExposureSurface: string | null;
  latestExposureAt: string | null;
  latestOutcomeType: string | null;
  latestOutcomeAt: string | null;
};

type BaseQueueMember = {
  id: string;
  displayName: string;
  email: string | null;
  city: string | null;
  state: string | null;
  membershipTier: 'FREE_CORE' | 'FOUNDING' | 'MEMBER';
  verificationLabel: string;
  activeConversationCount: number;
  pendingPlanCount: number;
  cooledConversationCount: number;
  relatedMatchId: string | null;
};

type QueueMember = BaseQueueMember & {
  queueState: ConciergeQueueState;
  warmIntroLoop: WarmIntroLoopSummary | null;
  followThrough: MemberFollowThroughSummary | null;
};

type BaseQueueMatch = {
  matchId: string;
  label: string;
  status: string;
  lastActivityAt: string | null;
  messageCount: number;
  planStatus: string | null;
  stakeStatus: string | null;
};

type QueueMatch = BaseQueueMatch & {
  queueState: ConciergeQueueState;
  warmIntroLoop: WarmIntroLoopSummary | null;
  followThrough: MatchFollowThroughSummary | null;
};

type MatchFeedbackSummary = {
  memberId: string | null;
  memberName: string;
  submittedAt: string;
  followUpInterest: 'yes' | 'maybe' | 'no' | null;
  connection: number | null;
  logistics: number | null;
  feltSafe: number | null;
  notes: string | null;
};

type MatchPlanSummary = {
  id: string;
  status: string;
  activity: string | null;
  venue: string | null;
  startsAt: string | null;
  updatedAt: string;
  isPast: boolean;
  feedbacks: MatchFeedbackSummary[];
  responseLoop: PlanResponseLoopSummary | null;
  dayOfLoop: DateDayLoopSummary | null;
  outcomeLoop: OutcomeResolutionLoopSummary | null;
  alignmentLoop: OutcomeAlignmentLoopSummary | null;
  nextStepLoop: NextStepLoopSummary | null;
};

type MatchStakeSummary = {
  id: string;
  status: string;
  amountCents: number;
  currency: string;
  graceWindowHours: number;
  ruleOutcome: string | null;
  authorizedAt: string | null;
  releasedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type MemberOutcomeHighlight = {
  matchId: string;
  partnerName: string;
  planStartsAt: string | null;
  submittedAt: string;
  followUpInterest: 'yes' | 'maybe' | 'no' | null;
  connection: number | null;
  logistics: number | null;
  feltSafe: number | null;
  notes: string | null;
};

type MemberRelatedMatch = {
  matchId: string;
  partnerId: string | null;
  partnerName: string;
  status: string;
  lastActivityAt: string | null;
  introWindowClosed: boolean;
  unread: boolean;
  messageCount: number;
  plan: MatchPlanSummary | null;
  dateStake: MatchStakeSummary | null;
  warmIntroLoop: WarmIntroLoopSummary | null;
  followThrough: MatchFollowThroughSummary | null;
};

type BaseMemberDossier = {
  member: {
    id: string;
    displayName: string;
    email: string | null;
    city: string | null;
    state: string | null;
    bio: string | null;
    launchMode: string | null;
    intakeStatus: 'not_started' | 'in_progress' | 'submitted';
    membershipTier: 'FREE_CORE' | 'FOUNDING' | 'MEMBER';
    planStatus: string;
    membershipActiveUntil: string | null;
    membershipSource: string | null;
    verificationLabel: string;
    phoneVerified: boolean;
    selfieStatus: string;
    faceCheckStatus: string;
    moderationState: string | null;
    profileReadinessPercent: number;
  };
  snapshotSummary: ConciergeSnapshotSummary;
  relationshipProfile: {
    band: 'FOUNDATION' | 'GROWING' | 'HIGH_SIGNAL';
    overallScore: number;
    trustScore: number;
    outcomeScore: number;
    summaryBullets: string[];
    behavior: {
      activeDays30: number;
      chatsOpened30: number;
      messagesSent30: number;
      successfulDates90: number;
      noShowOrFailedDates90: number;
      reportsAgainst90: number;
      outcomeScore: number;
    };
  };
  counts: {
    totalMatches: number;
    activeConversationCount: number;
    cooledConversationCount: number;
    pendingPlanCount: number;
    pendingReflectionCount: number;
    unreadMatches: number;
    reportsAgainst90: number;
    openModerationCases: number;
  };
  flags: string[];
  nextBestActions: Array<{
    key: string;
    title: string;
    detail: string;
    conciergeMode: string;
    ctaPath: string;
  }>;
  recentOutcomeHighlights: MemberOutcomeHighlight[];
  relatedMatches: MemberRelatedMatch[];
  warmIntroLoops: Array<{
    matchId: string;
    partnerName: string;
    label: string;
    summary: string;
  }>;
  followThrough: MemberFollowThroughSummary | null;
};

type MemberDossier = BaseMemberDossier & {
  queueState: ConciergeQueueState;
};

type MatchParticipant = {
  id: string;
  displayName: string;
  email: string | null;
  age: number | null;
  city: string | null;
  state: string | null;
  membershipTier: 'FREE_CORE' | 'FOUNDING' | 'MEMBER';
  verificationLabel: string;
  phoneVerified: boolean;
  selfieStatus: string;
  moderationState: string | null;
  snapshotSummary: ConciergeSnapshotSummary;
};

type MatchChemistryInfluenceSummary = {
  memberId: string;
  memberName: string;
  counterpartId: string;
  counterpartName: string;
  eligible: boolean;
  applied: boolean;
  state: 'inactive' | 'eligible' | 'applied';
  reason: ChemistryRerankMemberReasonCode;
  confidenceBucket: 'medium' | 'high' | null;
  boostBand: ChemistryRerankBoostBand;
};

type BaseMatchDossier = {
  match: {
    matchId: string;
    status: string;
    createdAt: string;
    chatOpenedAt: string | null;
    closesAt: string | null;
    introWindowClosed: boolean;
    lastActivityAt: string | null;
  };
  members: MatchParticipant[];
  conversation: {
    messageCount: number;
    reciprocalExchange: boolean;
    lastMessage: {
      senderId: string;
      senderName: string;
      text: string;
      createdAt: string;
    } | null;
  };
  plan: MatchPlanSummary | null;
  dateStake: MatchStakeSummary | null;
  warmIntroLoop: WarmIntroLoopSummary | null;
  chemistryInfluence: MatchChemistryInfluenceSummary[];
  followThrough: MatchFollowThroughSummary | null;
  experiments: AdminJourneyExperimentSummary[];
  safety: {
    pairReportCount: number;
    openModerationCases: number;
  };
};

type MatchDossier = BaseMatchDossier & {
  queueState: ConciergeQueueState;
};

export type AdminConciergeWorkspace = {
  generatedAt: string;
  viewerAdminId: string | null;
  experiments: {
    queueStrategy: AdminJourneyExperimentSummary | null;
  };
  queue: {
    coverage: ConciergeQueueCoverage;
    bucketCounts: ConciergeBucketCounts;
    members: QueueMember[];
    matches: QueueMatch[];
  };
  selectedMemberId: string | null;
  selectedMatchId: string | null;
  member: MemberDossier | null;
  match: MatchDossier | null;
  actions: {
    member: ConciergeTargetActionPanel;
    match: ConciergeTargetActionPanel;
  };
};

type RichMatchRecord = Prisma.MatchGetPayload<{
  select: {
    id: true;
    status: true;
    createdAt: true;
    chatOpenedAt: true;
    closesAt: true;
    a: true;
    b: true;
    userA: {
      select: {
        id: true;
        email: true;
        planStatus: true;
        membershipActiveUntil: true;
        membershipSource: true;
        phoneVerified: true;
        phoneVerifiedAt: true;
        selfieStatus: true;
        moderationState: true;
        profile: {
          select: {
            displayName: true;
            birthdate: true;
            bio: true;
          };
        };
        valuesMap: {
          select: {
            map: true;
          };
        };
        phoneVerification: {
          select: {
            verifiedAt: true;
          };
        };
      };
    };
    userB: {
      select: {
        id: true;
        email: true;
        planStatus: true;
        membershipActiveUntil: true;
        membershipSource: true;
        phoneVerified: true;
        phoneVerifiedAt: true;
        selfieStatus: true;
        moderationState: true;
        profile: {
          select: {
            displayName: true;
            birthdate: true;
            bio: true;
          };
        };
        valuesMap: {
          select: {
            map: true;
          };
        };
        phoneVerification: {
          select: {
            verifiedAt: true;
          };
        };
      };
    };
    messages: {
      orderBy: {
        createdAt: 'desc';
      };
      take: 6;
      select: {
        id: true;
        senderId: true;
        body: true;
        createdAt: true;
      };
    };
    dateStakes: {
      orderBy: {
        updatedAt: 'desc';
      };
      take: 1;
      select: {
        id: true;
        status: true;
        amountCents: true;
        currency: true;
        graceWindowHours: true;
        ruleOutcome: true;
        authorizedAt: true;
        releasedAt: true;
        completedAt: true;
        createdAt: true;
        updatedAt: true;
      };
    };
    dates: {
      orderBy: {
        startsAt: 'desc';
      };
      take: 1;
      select: {
        id: true;
        status: true;
        activity: true;
        venue: true;
        startsAt: true;
        updatedAt: true;
        responses: {
          orderBy: {
            updatedAt: 'desc';
          };
          take: 6;
          select: {
            userId: true;
            viewedAt: true;
            intent: true;
            respondedAt: true;
            updatedAt: true;
          };
        };
        dayOfSignals: {
          orderBy: {
            updatedAt: 'desc';
          };
          take: 6;
          select: {
            userId: true;
            viewedAt: true;
            kind: true;
            signaledAt: true;
            updatedAt: true;
          };
        };
        outcomeResolutions: {
          orderBy: {
            updatedAt: 'desc';
          };
          take: 6;
          select: {
            userId: true;
            viewedAt: true;
            intent: true;
            respondedAt: true;
            updatedAt: true;
          };
        };
        nextStepDecisions: {
          orderBy: {
            updatedAt: 'desc';
          };
          take: 6;
          select: {
            userId: true;
            viewedAt: true;
            intent: true;
            respondedAt: true;
            updatedAt: true;
          };
        };
        feedbacks: {
          orderBy: {
            createdAt: 'desc';
          };
          take: 6;
          select: {
            fromUser: true;
            scores: true;
            notes: true;
            createdAt: true;
          };
        };
      };
    };
  };
}>;

function toWarmIntroLoopStatus(status: WarmIntroResolutionStatus): WarmIntroLoopStatus {
  return status === 'intro_help_requested' ? 'concierge_help_requested' : status;
}

function warmIntroLoopLabel(status: WarmIntroLoopStatus): string {
  if (status === 'concierge_help_requested') {
    return 'Concierge help requested';
  }
  if (status === 'intro_mutual_interest') {
    return 'Mutual interest';
  }
  if (status === 'opener_ready') {
    return 'Opener ready';
  }
  if (status === 'opener_sent_or_chat_started') {
    return 'Chat started after intro';
  }
  if (status === 'intro_waiting_on_other_member') {
    return 'Waiting on other member';
  }
  if (status === 'intro_passed') {
    return 'Passed';
  }
  if (status === 'intro_closed') {
    return 'Closed';
  }
  return 'Pending response';
}

function selectWarmIntroParticipants(
  match: RichMatchRecord,
  audience: WarmIntroPacketRecord['audience'],
) {
  const selected: Array<{
    memberId: string;
    memberName: string;
    memberSide: WarmIntroMemberSide;
  }> = [];

  if ((audience === 'member_a' || audience === 'both') && match.a && match.userA) {
    selected.push({
      memberId: match.a,
      memberName: deriveConciergeDisplayName(
        match.userA.profile?.displayName ?? null,
        match.userA.email ?? null,
      ),
      memberSide: 'member_a',
    });
  }
  if ((audience === 'member_b' || audience === 'both') && match.b && match.userB) {
    selected.push({
      memberId: match.b,
      memberName: deriveConciergeDisplayName(
        match.userB.profile?.displayName ?? null,
        match.userB.email ?? null,
      ),
      memberSide: 'member_b',
    });
  }

  return selected;
}

function buildWarmIntroLoopSummary(params: {
  match: RichMatchRecord;
  warmIntro: WarmIntroPacketRecord | null;
  guidedNudge: GuidedNudgeRecord | null;
}): WarmIntroLoopSummary | null {
  const { match, warmIntro, guidedNudge } = params;
  if (!warmIntro) {
    return null;
  }

  const members = selectWarmIntroParticipants(match, warmIntro.audience).map((participant) => {
    const state = getWarmIntroMemberState(warmIntro.memberStates, {
      workflowStatus: warmIntro.status,
      memberId: participant.memberId,
      memberSide: participant.memberSide,
    });
    return {
      memberId: participant.memberId,
      memberName: participant.memberName,
      memberSide: participant.memberSide,
      lifecycleStatus: state.lifecycleStatus,
      responseIntent: state.responseIntent,
      viewedAt: state.viewedAt,
      respondedAt: state.respondedAt,
    } satisfies WarmIntroLoopMemberState;
  });

  const lastMessageAt = match.messages[0]?.createdAt ?? null;
  const cooled = isCooled(lastMessageAt ?? match.chatOpenedAt ?? match.createdAt);
  const resolution = deriveWarmIntroResolutionSnapshot({
    packet: warmIntro,
    audienceMembers: members.map((member) => ({
      memberId: member.memberId,
      memberSide: member.memberSide,
    })),
    conversation: {
      matchStatus: match.status,
      chatOpenedAt: match.chatOpenedAt?.toISOString() ?? null,
      lastMessageAt: lastMessageAt?.toISOString() ?? null,
      messageCount: match.messages.length,
    },
  });

  const waitingOnNames = members
    .filter((member) => resolution.waitingOnMemberIds.includes(member.memberId))
    .map((member) => member.memberName);
  const helpRequestedNames = members
    .filter((member) => member.responseIntent === 'need_help')
    .map((member) => member.memberName);
  const passedNames = members
    .filter((member) => member.responseIntent === 'pass')
    .map((member) => member.memberName);
  const deferredNames = members
    .filter((member) => member.responseIntent === 'not_now')
    .map((member) => member.memberName);

  const conversionSignals =
    resolution.status === 'opener_sent_or_chat_started'
      ? [
          resolution.conversationStartedAt
            ? `A real opener or chat activity is on file since ${new Date(resolution.conversationStartedAt).toLocaleString()}.`
            : 'A real opener or chat activity is already on file after the warm intro.',
          ...(cooled
            ? [
                'The conversation later cooled, so any follow-up should be deliberate rather than assumed.',
              ]
            : []),
        ]
      : resolution.status === 'intro_help_requested'
        ? helpRequestedNames.map((name) =>
            guidedNudge
              ? `${name} asked for help opening, and a guided draft is already on file.`
              : `${name} asked for help opening, and concierge still owes an assistive draft.`,
          )
        : resolution.status === 'intro_mutual_interest' || resolution.status === 'opener_ready'
          ? [
              'Both members have positive intro responses on file, but the opener has not started yet.',
              guidedNudge
                ? 'A guided opening-move draft already exists for the next assistive step.'
                : 'The next useful operator action is an opening-move assist or low-pressure handoff draft.',
            ]
          : resolution.status === 'intro_passed'
            ? passedNames.map(
                (name) =>
                  `${name} passed on this intro, so the correct next step is closure, not nudging.`,
              )
            : resolution.status === 'intro_closed'
              ? deferredNames.length
                ? deferredNames.map(
                    (name) =>
                      `${name} said not now, so this intro should stay paused instead of being pushed.`,
                  )
                : [
                    'This intro is archived or superseded and no longer represents a live member-facing path.',
                  ]
              : members.map((member) => {
                  if (resolution.waitingOnMemberIds.includes(member.memberId)) {
                    return member.lifecycleStatus === 'intro_response_needed'
                      ? `${member.memberName} viewed the intro${member.viewedAt ? ` on ${new Date(member.viewedAt).toLocaleString()}` : ''} but has not replied yet.`
                      : `${member.memberName} still has not responded to the live intro.`;
                  }
                  return `${member.memberName} already gave a live intro response, so the remaining blocker sits with the other member.`;
                });

  const summary =
    resolution.status === 'intro_help_requested'
      ? 'A member explicitly asked concierge for opening-move help, so the next real action is an assistive draft or operator handoff.'
      : resolution.status === 'intro_mutual_interest' || resolution.status === 'opener_ready'
        ? 'Both members are warm on record, but the first real opener has not started yet.'
        : resolution.status === 'opener_sent_or_chat_started'
          ? 'A real opener or chat has already started after the intro, so the operator view should shift from intro resolution to message momentum.'
          : resolution.status === 'intro_passed'
            ? 'A member passed on this intro, so the correct operator action is closure instead of more nudging.'
            : resolution.status === 'intro_closed'
              ? deferredNames.length
                ? 'The latest intro state is effectively closed for now, so concierge should not force momentum.'
                : 'This intro packet is archived or superseded, so it no longer represents live member-facing momentum.'
              : waitingOnNames.length > 0
                ? `The live blocker is still waiting on ${waitingOnNames.join(' and ')} to respond.`
                : 'The intro is live, but member response is still incomplete.';

  const status = toWarmIntroLoopStatus(resolution.status);

  return {
    packetId: warmIntro.id,
    status,
    label: warmIntroLoopLabel(status),
    summary,
    createdAt: warmIntro.createdAt,
    surfacedAt: warmIntro.updatedAt,
    latestResponseAt: resolution.latestResponseAt,
    memberStates: members,
    conversionSignals,
    waitingOnMemberIds: resolution.waitingOnMemberIds,
    mutualInterest: resolution.mutualInterest,
    openerReady: resolution.openerReady,
    openerSentOrChatStarted: resolution.openerSentOrChatStarted,
    conversationStartedAt: resolution.conversationStartedAt,
  };
}

const QUEUE_MATCH_RETURN_LIMIT = 8;
const QUEUE_MEMBER_RETURN_LIMIT = 16;
const QUEUE_MATCH_SCAN_LIMIT = 80;
const MEMBER_MATCH_LIMIT = 8;
const COOLED_ACTIVITY_DAYS = 4;
const ACTIVE_CONCIERGE_ACTION_STATUSES: ConciergeAction['status'][] = [
  'needs_action',
  'waiting_on_member',
  'safety_review',
];

const QUEUE_RECOVERY_MATCH_WHERE = {
  dates: {
    some: {
      OR: [
        {
          responses: {
            some: {
              intent: { in: ['need_different_time', 'ask_concierge_for_help'] },
            },
          },
        },
        {
          dayOfSignals: {
            some: {
              kind: { in: ['running_late', 'need_new_time', 'help_me', 'report_no_show'] },
            },
          },
        },
        {
          outcomeResolutions: {
            some: {
              intent: {
                in: [
                  'did_not_happen_need_recovery',
                  'need_concierge_help',
                  'felt_unsafe',
                ],
              },
            },
          },
        },
        {
          nextStepDecisions: {
            some: {
              intent: {
                in: [
                  'help_me_plan_second_date',
                  'help_me_close_kindly',
                  'i_need_concierge_help',
                ],
              },
            },
          },
        },
      ],
    },
  },
} satisfies Prisma.MatchWhereInput;

const QUEUE_SAFETY_MATCH_WHERE = {
  OR: [
    { userA: { moderationState: { not: 'CLEAR' } } },
    { userB: { moderationState: { not: 'CLEAR' } } },
    { userA: { moderationCasesSubject: { some: { resolvedAt: null } } } },
    { userB: { moderationCasesSubject: { some: { resolvedAt: null } } } },
    {
      dates: {
        some: {
          OR: [
            { dayOfSignals: { some: { kind: 'report_no_show' } } },
            { outcomeResolutions: { some: { intent: 'felt_unsafe' } } },
          ],
        },
      },
    },
  ],
} satisfies Prisma.MatchWhereInput;

function emptyBucketCounts(): ConciergeBucketCounts {
  return {
    needs_action: 0,
    waiting_on_member: 0,
    needs_opener_help: 0,
    conversation_stalled: 0,
    plan_assist_ready: 0,
    plan_recovery: 0,
    date_day_attention: 0,
    outcome_follow_up: 0,
    second_date_follow_up: 0,
    graceful_close_follow_up: 0,
    safety_follow_up: 0,
    resolved: 0,
    closed: 0,
    safety_review: 0,
  };
}

function compareQueuePriority(left: ConciergeQueuePriority, right: ConciergeQueuePriority): number {
  const weight: Record<ConciergeQueuePriority, number> = {
    high: 3,
    normal: 2,
    light: 1,
  };
  return weight[right] - weight[left];
}

function buildBucketCounts(members: QueueMember[], matches: QueueMatch[]): ConciergeBucketCounts {
  const counts = emptyBucketCounts();
  for (const item of [...members, ...matches]) {
    counts[item.queueState.bucket] += 1;
  }
  return counts;
}

function mapAttentionToPriority(
  level: MatchFollowThroughSummary['attentionLevel'],
): ConciergeQueuePriority {
  if (level === 'high') {
    return 'high';
  }
  if (level === 'normal') {
    return 'normal';
  }
  return 'light';
}

function getActiveActionQueueBucket(action: ConciergeAction | null): ConciergeQueueBucket | null {
  if (
    action?.status === 'needs_action' ||
    action?.status === 'waiting_on_member' ||
    action?.status === 'safety_review'
  ) {
    return action.status;
  }
  return null;
}

function buildQueueStateFromFollowThrough(params: {
  summary: MatchFollowThroughSummary | MemberFollowThroughSummary | null;
  latestAction: ConciergeAction | null;
  actionCount: number;
}): ConciergeQueueState {
  const { summary, latestAction, actionCount } = params;
  const activeActionBucket = getActiveActionQueueBucket(latestAction);
  return {
    bucket: activeActionBucket ?? summary?.queueBucket ?? 'resolved',
    priority:
      activeActionBucket === 'safety_review'
        ? 'high'
        : mapAttentionToPriority(summary?.attentionLevel ?? 'light'),
    reasonSummary:
      latestAction?.summary ?? summary?.reasonSummary ?? 'No active concierge issue is open.',
    lastTouchedAt: latestAction?.updatedAt.toISOString() ?? summary?.lastMeaningfulAt ?? null,
    latestAction: serializeConciergeActionSummary(latestAction),
    actionCount,
  };
}

function groupActionsByTarget(actions: ConciergeAction[]): {
  members: Map<string, ConciergeAction[]>;
  matches: Map<string, ConciergeAction[]>;
} {
  const members = new Map<string, ConciergeAction[]>();
  const matches = new Map<string, ConciergeAction[]>();

  for (const action of actions) {
    const map = action.targetType === 'member' ? members : matches;
    const current = map.get(action.targetId) ?? [];
    current.push(action);
    map.set(action.targetId, current);
  }

  return { members, matches };
}

function buildActionPanel(
  targetType: 'member' | 'match',
  targetId: string | null,
  actions: ConciergeAction[],
  audits: ConciergeActionTimelineEvent[],
): ConciergeTargetActionPanel {
  const activeAction = pickActiveConciergeAction(actions);
  return {
    targetType,
    targetId,
    latestAction: actions[0] ? serializeConciergeAction(actions[0]) : null,
    activeAction: activeAction ? serializeConciergeAction(activeAction) : null,
    history: actions.slice(0, 8).map((action) => serializeConciergeAction(action)),
    timeline: audits,
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, unknown>;
}

function isMissingKnownTable(error: unknown, tableTokens: string[]): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const candidate = error as { code?: unknown; message?: unknown; meta?: Prisma.JsonObject };
  const code = typeof candidate.code === 'string' ? candidate.code : '';
  const table = typeof candidate.meta?.table === 'string' ? candidate.meta.table.toLowerCase() : '';
  const message = typeof candidate.message === 'string' ? candidate.message.toLowerCase() : '';
  const hasToken = tableTokens.some((token) => table.includes(token) || message.includes(token));

  if (!hasToken) {
    return false;
  }

  if (code === 'P2021') {
    return true;
  }

  return message.includes('does not exist') || message.includes('not found');
}

function isMissingMatchSlateTableError(error: unknown): boolean {
  return isMissingKnownTable(error, ['matchslate', 'match_slates']);
}

async function loadMatchChemistryInfluenceSummaries(
  participants: MatchParticipant[],
): Promise<MatchChemistryInfluenceSummary[]> {
  if (participants.length < 2) {
    return [];
  }

  const participantIds = participants.map((participant) => participant.id);
  let slates: Array<{ userId: string; data: Prisma.JsonValue | null }> = [];
  try {
    slates = await prisma.matchSlate.findMany({
      where: {
        userId: { in: participantIds },
      },
      select: {
        userId: true,
        data: true,
      },
    });
  } catch (error) {
    if (!isMissingMatchSlateTableError(error)) {
      throw error;
    }
    return [];
  }

  const slateSummariesByUserId = new Map(
    slates.map((slate) => [slate.userId, parseChemistryRerankSummariesFromMatchSlate(slate.data)]),
  );

  return participants.flatMap((participant) => {
    const counterpart = participants.find((candidate) => candidate.id !== participant.id);
    if (!counterpart) {
      return [];
    }

    const summary =
      slateSummariesByUserId.get(participant.id)?.get(counterpart.id) ?? null;
    if (!summary) {
      return [];
    }

    return [
      {
        memberId: participant.id,
        memberName: participant.displayName,
        counterpartId: counterpart.id,
        counterpartName: counterpart.displayName,
        eligible: summary.eligible,
        applied: summary.applied,
        state: summary.state,
        reason: summary.reason,
        confidenceBucket: summary.confidenceBucket,
        boostBand: summary.boostBand,
      },
    ];
  });
}

const MATCH_RESPONSE_TIMELINE_EVENTS = new Set([
  'plan.response_viewed',
  'plan.response_submitted',
  'plan.response_help_requested',
  'plan.response_needs_new_time',
  'plan.response_not_ready',
  'plan.reconfirm_requested',
  'plan.day_of_viewed',
  'plan.day_of_still_on',
  'plan.day_of_running_late',
  'plan.day_of_needs_new_time',
  'plan.day_of_help_requested',
  'plan.day_of_no_show_reported',
  'plan.outcome_viewed',
  'plan.outcome_submitted',
  'plan.outcome_second_date_interested',
  'plan.outcome_not_sure_yet',
  'plan.outcome_graceful_close',
  'plan.outcome_recovery_requested',
  'plan.outcome_help_requested',
  'plan.outcome_safety_flagged',
  'next_step.viewed',
  'next_step.intent_submitted',
  'next_step.second_date_help_requested',
  'next_step.keep_light_selected',
  'next_step.more_time_selected',
  'next_step.closure_help_requested',
  'next_step.concierge_help_requested',
]);

function asString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

function normalizeFeedbackInterest(value: unknown): 'yes' | 'maybe' | 'no' | null {
  const normalized = asString(value)?.toLowerCase() ?? null;
  if (normalized === 'yes' || normalized === 'maybe' || normalized === 'no') {
    return normalized;
  }
  return null;
}

function normalizeFeedbackScore(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  const rounded = Math.round(value);
  return rounded >= 1 && rounded <= 5 ? rounded : null;
}

function toIso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

function computeAge(value: Date | null | undefined): number | null {
  if (!value) {
    return null;
  }
  const birthdate = new Date(value);
  if (Number.isNaN(birthdate.getTime())) {
    return null;
  }
  const today = new Date();
  let age = today.getFullYear() - birthdate.getFullYear();
  const monthDiff = today.getMonth() - birthdate.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthdate.getDate())) {
    age -= 1;
  }
  return age > 0 ? age : null;
}

function isPastPlan(startsAt: Date | null | undefined): boolean {
  return Boolean(startsAt && startsAt.getTime() < Date.now());
}

function hasReciprocalMessages(messages: RichMatchRecord['messages']): boolean {
  const senderIds = new Set(messages.map((message) => message.senderId));
  return senderIds.size >= 2;
}

function computeLastActivityAt(match: RichMatchRecord): Date {
  const candidates = [
    match.messages[0]?.createdAt ?? null,
    match.dateStakes[0]?.updatedAt ?? null,
    match.dates[0]?.feedbacks[0]?.createdAt ?? null,
    match.dates[0]?.responses[0]?.updatedAt ?? null,
    match.dates[0]?.dayOfSignals[0]?.updatedAt ?? null,
    match.dates[0]?.outcomeResolutions[0]?.updatedAt ?? null,
    match.dates[0]?.nextStepDecisions[0]?.updatedAt ?? null,
    match.dates[0]?.updatedAt ?? null,
    match.dates[0]?.startsAt ?? null,
    match.chatOpenedAt ?? null,
    match.createdAt,
  ].filter((value): value is Date => Boolean(value));

  return candidates.sort((left, right) => right.getTime() - left.getTime())[0] ?? match.createdAt;
}

function buildMatchLabel(match: RichMatchRecord): string {
  const names = [
    match.userA?.profile?.displayName ?? null,
    match.userB?.profile?.displayName ?? null,
  ].filter((value): value is string => Boolean(value && value.trim()));
  if (names.length === 2) {
    return names.join(' + ');
  }
  if (names.length === 1) {
    return names[0];
  }
  return 'Match';
}

function isCooled(lastActivityAt: Date | null): boolean {
  if (!lastActivityAt) {
    return false;
  }
  const diffDays = (Date.now() - lastActivityAt.getTime()) / (1000 * 60 * 60 * 24);
  return diffDays >= COOLED_ACTIVITY_DAYS;
}

function formatMembershipTier(record: {
  planStatus: string | null;
  membershipActiveUntil: Date | null;
  membershipSource: string | null;
}): 'FREE_CORE' | 'FOUNDING' | 'MEMBER' {
  const tier = resolveMembershipTier({
    planStatus: record.planStatus ?? undefined,
    membershipActiveUntil: record.membershipActiveUntil ?? undefined,
    membershipSource: record.membershipSource as any,
    paypalPlanId: null,
  });
  if (tier === 'FOUNDING_VERIFIED') {
    return 'FOUNDING';
  }
  if (tier === 'VERIFIED') {
    return 'MEMBER';
  }
  return 'FREE_CORE';
}

function formatVerificationLabel(record: {
  phoneVerified: boolean;
  phoneVerifiedAt: Date | null;
  phoneVerification: { verifiedAt: Date | null } | null;
  selfieStatus: string | null;
}): string {
  const phoneOk = isPhoneVerified({
    phoneVerified: record.phoneVerified,
    phoneVerifiedAt: record.phoneVerifiedAt,
    phoneVerification: record.phoneVerification,
  });
  const selfie = (record.selfieStatus ?? 'none').trim().toLowerCase();
  if (phoneOk && selfie === 'approved') {
    return 'Phone + selfie verified';
  }
  if (phoneOk) {
    return 'Phone verified';
  }
  if (selfie === 'approved') {
    return 'Selfie approved';
  }
  if (selfie === 'pending') {
    return 'Selfie review pending';
  }
  return 'Verification incomplete';
}

function serializeFeedbacks(
  feedbacks: RichMatchRecord['dates'][number]['feedbacks'],
  nameByUserId: Map<string, string>,
): MatchFeedbackSummary[] {
  const seen = new Set<string>();
  const items: MatchFeedbackSummary[] = [];
  for (const feedback of feedbacks) {
    const key = feedback.fromUser ?? `unknown-${feedback.createdAt.toISOString()}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const scores = asRecord(feedback.scores);
    items.push({
      memberId: feedback.fromUser ?? null,
      memberName: feedback.fromUser ? (nameByUserId.get(feedback.fromUser) ?? 'Member') : 'Member',
      submittedAt: feedback.createdAt.toISOString(),
      followUpInterest: normalizeFeedbackInterest(scores.followUpInterest),
      connection: normalizeFeedbackScore(scores.connection),
      logistics: normalizeFeedbackScore(scores.logistics),
      feltSafe: normalizeFeedbackScore(scores.feltSafe),
      notes: asString(feedback.notes),
    });
  }
  return items;
}

function serializeMatchAuditTimeline(
  audits: Array<{
    id: string;
    actor: string;
    action: string;
    entityId: string;
    after: Prisma.JsonValue | null;
    notes: string | null;
    createdAt: Date;
  }>,
): ConciergeActionTimelineEvent[] {
  return audits
    .filter((audit) => MATCH_RESPONSE_TIMELINE_EVENTS.has(audit.action))
    .map((audit) => {
      const after = asRecord(audit.after);
      const responseIntent = asString(after.responseIntent);
      const dayOfSignalKind = asString(after.dayOfSignalKind);
      const outcomeIntent = asString(after.outcomeIntent);
      const nextStepIntent = asString(after.nextStepIntent);
      const planActivity = asString(after.planActivity);
      const planVenue = asString(after.planVenue);
      const summary = responseIntent
        ? `Intent: ${responseIntent.replaceAll('_', ' ')}`
        : dayOfSignalKind
          ? `Date-day signal: ${dayOfSignalKind.replaceAll('_', ' ')}`
          : outcomeIntent
            ? `Outcome: ${outcomeIntent.replaceAll('_', ' ')}`
            : nextStepIntent
              ? `Next step: ${nextStepIntent.replaceAll('_', ' ')}`
              : [planActivity, planVenue].filter(Boolean).join(' • ') || asString(after.summary);
      return {
        id: audit.id,
        actionId: audit.entityId,
        actor: audit.actor,
        eventType: audit.action,
        targetType: 'match',
        targetId: audit.entityId,
        status: null,
        workflowStatus: null,
        summary,
        draftProvenance: null,
        notes: audit.notes ?? null,
        createdAt: audit.createdAt.toISOString(),
      } satisfies ConciergeActionTimelineEvent;
    });
}

function serializePlan(match: RichMatchRecord): MatchPlanSummary | null {
  const plan = match.dates[0];
  if (!plan) {
    return null;
  }
  const nameByUserId = new Map<string, string>();
  if (match.a) {
    nameByUserId.set(
      match.a,
      deriveConciergeDisplayName(
        match.userA?.profile?.displayName ?? null,
        match.userA?.email ?? null,
      ),
    );
  }
  if (match.b) {
    nameByUserId.set(
      match.b,
      deriveConciergeDisplayName(
        match.userB?.profile?.displayName ?? null,
        match.userB?.email ?? null,
      ),
    );
  }
  const feedbacks = serializeFeedbacks(plan.feedbacks, nameByUserId);
  const responseLoop = buildPlanResponseLoopSummary({
    matchStatus: match.status,
    hasPlan: true,
    planStatus: plan.status ?? null,
    planStartsAt: plan.startsAt,
    planUpdatedAt: plan.updatedAt,
    participantIds: [match.a, match.b].filter((value): value is string => Boolean(value)),
    memberNames: Object.fromEntries(nameByUserId),
    feedbackByUserId: new Set(
      feedbacks
        .map((feedback) => feedback.memberId)
        .filter((value): value is string => Boolean(value)),
    ),
    responses: plan.responses.map((response) => ({
      userId: response.userId,
      viewedAt: response.viewedAt,
      intent: response.intent,
      respondedAt: response.respondedAt,
    })),
  });
  const dayOfLoop = buildDateDayLoopSummary({
    matchStatus: match.status,
    hasPlan: true,
    planStatus: plan.status ?? null,
    planStartsAt: plan.startsAt,
    planUpdatedAt: plan.updatedAt,
    participantIds: [match.a, match.b].filter((value): value is string => Boolean(value)),
    memberNames: Object.fromEntries(nameByUserId),
    feedbackByUserId: new Set(
      feedbacks
        .map((feedback) => feedback.memberId)
        .filter((value): value is string => Boolean(value)),
    ),
    signals: plan.dayOfSignals.map((signal) => ({
      userId: signal.userId,
      viewedAt: signal.viewedAt,
      kind: signal.kind,
      signaledAt: signal.signaledAt,
    })),
  });
  const outcomeLoop = buildOutcomeResolutionLoopSummary({
    matchStatus: match.status,
    hasPlan: true,
    planStatus: plan.status ?? null,
    planStartsAt: plan.startsAt,
    planUpdatedAt: plan.updatedAt,
    participantIds: [match.a, match.b].filter((value): value is string => Boolean(value)),
    memberNames: Object.fromEntries(nameByUserId),
    outcomes: plan.outcomeResolutions.map((outcome) => ({
      userId: outcome.userId,
      viewedAt: outcome.viewedAt,
      intent: outcome.intent,
      respondedAt: outcome.respondedAt,
    })),
  });
  const alignmentLoop = buildOutcomeAlignmentLoopSummary({
    matchStatus: match.status,
    hasPlan: true,
    planStatus: plan.status ?? null,
    planStartsAt: plan.startsAt,
    planUpdatedAt: plan.updatedAt,
    participantIds: [match.a, match.b].filter((value): value is string => Boolean(value)),
    memberNames: Object.fromEntries(nameByUserId),
    outcomes: plan.outcomeResolutions.map((outcome) => ({
      userId: outcome.userId,
      viewedAt: outcome.viewedAt,
      intent: outcome.intent,
      respondedAt: outcome.respondedAt,
    })),
  });
  const nextStepLoop = buildNextStepLoopSummary({
    matchStatus: match.status,
    hasPlan: true,
    planStatus: plan.status ?? null,
    planStartsAt: plan.startsAt,
    planUpdatedAt: plan.updatedAt,
    participantIds: [match.a, match.b].filter((value): value is string => Boolean(value)),
    memberNames: Object.fromEntries(nameByUserId),
    outcomes: plan.outcomeResolutions.map((outcome) => ({
      userId: outcome.userId,
      viewedAt: outcome.viewedAt,
      intent: outcome.intent,
      respondedAt: outcome.respondedAt,
    })),
    nextSteps: plan.nextStepDecisions.map((decision) => ({
      userId: decision.userId,
      viewedAt: decision.viewedAt,
      intent: decision.intent,
      respondedAt: decision.respondedAt,
    })),
  });
  return {
    id: plan.id,
    status: plan.status ?? 'unknown',
    activity: plan.activity ?? null,
    venue: plan.venue ?? null,
    startsAt: toIso(plan.startsAt),
    updatedAt: plan.updatedAt.toISOString(),
    isPast: isPastPlan(plan.startsAt),
    feedbacks,
    responseLoop,
    dayOfLoop,
    outcomeLoop,
    alignmentLoop,
    nextStepLoop,
  };
}

function serializeStake(match: RichMatchRecord): MatchStakeSummary | null {
  const stake = match.dateStakes[0];
  if (!stake) {
    return null;
  }
  return {
    id: stake.id,
    status: stake.status,
    amountCents: stake.amountCents,
    currency: stake.currency,
    graceWindowHours: stake.graceWindowHours,
    ruleOutcome: stake.ruleOutcome ?? null,
    authorizedAt: toIso(stake.authorizedAt),
    releasedAt: toIso(stake.releasedAt),
    completedAt: toIso(stake.completedAt),
    createdAt: stake.createdAt.toISOString(),
    updatedAt: stake.updatedAt.toISOString(),
  };
}

function toFollowThroughPlan(plan: MatchPlanSummary | null): FollowThroughMatchContext['plan'] {
  if (!plan) {
    return null;
  }
  return {
    id: plan.id,
    status: plan.status,
    startsAt: plan.startsAt,
    updatedAt: plan.updatedAt,
    isPast: plan.isPast,
    feedbackCount: plan.feedbacks.length,
    responseLoop: plan.responseLoop,
    dayOfLoop: plan.dayOfLoop,
    outcomeLoop: plan.outcomeLoop,
    alignmentLoop: plan.alignmentLoop ?? null,
    nextStepLoop: plan.nextStepLoop ?? null,
  };
}

function buildFollowThroughMatchContext(params: {
  matchId: string;
  label: string;
  matchStatus: string;
  chatOpenedAt: string | null;
  introWindowClosed: boolean;
  lastActivityAt: string | null;
  messageCount: number;
  participantCount: number;
  pairReportCount: number;
  openModerationCases: number;
  warmIntroLoop: WarmIntroLoopSummary | null;
  plan: MatchPlanSummary | null;
  dateStake: MatchStakeSummary | null;
}): FollowThroughMatchContext {
  return {
    matchId: params.matchId,
    label: params.label,
    matchStatus: params.matchStatus,
    chatOpenedAt: params.chatOpenedAt,
    introWindowClosed: params.introWindowClosed,
    lastActivityAt: params.lastActivityAt,
    messageCount: params.messageCount,
    participantCount: params.participantCount,
    pairReportCount: params.pairReportCount,
    openModerationCases: params.openModerationCases,
    warmIntroLoop: params.warmIntroLoop
      ? {
          status: params.warmIntroLoop.status,
          label: params.warmIntroLoop.label,
          summary: params.warmIntroLoop.summary,
          surfacedAt: params.warmIntroLoop.surfacedAt,
          latestResponseAt: params.warmIntroLoop.latestResponseAt,
          conversationStartedAt: params.warmIntroLoop.conversationStartedAt,
          openerSentOrChatStarted: params.warmIntroLoop.openerSentOrChatStarted,
        }
      : null,
    plan: toFollowThroughPlan(params.plan),
    dateStakeStatus: params.dateStake?.status ?? null,
  };
}

function buildParticipant(
  user: RichMatchRecord['userA'] | RichMatchRecord['userB'] | null,
): MatchParticipant | null {
  if (!user) {
    return null;
  }
  const mapValue = asRecord(user.valuesMap?.map);
  return {
    id: user.id,
    displayName: deriveConciergeDisplayName(user.profile?.displayName ?? null, user.email ?? null),
    email: user.email ?? null,
    age: computeAge(user.profile?.birthdate ?? null),
    city: asString(mapValue.city),
    state: asString(mapValue.state),
    membershipTier: formatMembershipTier(user),
    verificationLabel: formatVerificationLabel(user),
    phoneVerified: isPhoneVerified({
      phoneVerified: user.phoneVerified,
      phoneVerifiedAt: user.phoneVerifiedAt,
      phoneVerification: user.phoneVerification,
    }),
    selfieStatus: (user.selfieStatus ?? 'none').trim().toLowerCase(),
    moderationState: user.moderationState ?? null,
    snapshotSummary: buildConciergeSnapshotSummary(mapValue),
  };
}

function buildQueueMembers(matches: RichMatchRecord[]): BaseQueueMember[] {
  const items = new Map<string, BaseQueueMember>();

  for (const match of matches) {
    const plan = serializePlan(match);
    const lastActivityAt = computeLastActivityAt(match);
    const messageCount = match.messages.length;
    const participants = [buildParticipant(match.userA), buildParticipant(match.userB)].filter(
      (value): value is MatchParticipant => Boolean(value),
    );

    for (const participant of participants) {
      const current = items.get(participant.id) ?? {
        id: participant.id,
        displayName: participant.displayName,
        email: participant.email,
        city: participant.city,
        state: participant.state,
        membershipTier: participant.membershipTier,
        verificationLabel: participant.verificationLabel,
        activeConversationCount: 0,
        pendingPlanCount: 0,
        cooledConversationCount: 0,
        relatedMatchId: match.id,
      };

      if (match.status === 'chat_open' && messageCount > 0) {
        current.activeConversationCount += 1;
      }
      if (plan && !plan.isPast) {
        current.pendingPlanCount += 1;
      }
      if (match.status === 'chat_open' && messageCount > 0 && isCooled(lastActivityAt)) {
        current.cooledConversationCount += 1;
      }
      if (!current.relatedMatchId) {
        current.relatedMatchId = match.id;
      }

      items.set(participant.id, current);
    }
  }

  return Array.from(items.values()).sort((left, right) => {
    if (right.activeConversationCount !== left.activeConversationCount) {
      return right.activeConversationCount - left.activeConversationCount;
    }
    if (right.pendingPlanCount !== left.pendingPlanCount) {
      return right.pendingPlanCount - left.pendingPlanCount;
    }
    return left.displayName.localeCompare(right.displayName);
  });
}

function buildQueueMatches(matches: RichMatchRecord[]): BaseQueueMatch[] {
  return matches
    .map((match) => {
      const memberA = buildParticipant(match.userA);
      const memberB = buildParticipant(match.userB);
      return {
        matchId: match.id,
        label: `${memberA?.displayName ?? 'Member'} + ${memberB?.displayName ?? 'Member'}`,
        status: match.status ?? 'unknown',
        lastActivityAt: computeLastActivityAt(match).toISOString(),
        messageCount: match.messages.length,
        planStatus: match.dates[0]?.status ?? null,
        stakeStatus: match.dateStakes[0]?.status ?? null,
      };
    })
    .sort((left, right) => {
      const leftTime = left.lastActivityAt ? new Date(left.lastActivityAt).getTime() : 0;
      const rightTime = right.lastActivityAt ? new Date(right.lastActivityAt).getTime() : 0;
      return rightTime - leftTime;
    });
}

async function loadMatchRecords(params: {
  userId?: string;
  matchId?: string;
  matchIds?: string[];
  take?: number;
}): Promise<RichMatchRecord[]> {
  const where: Prisma.MatchWhereInput[] = [];
  if (params.userId) {
    where.push({ OR: [{ a: params.userId }, { b: params.userId }] });
  }
  if (params.matchId) {
    where.push({ id: params.matchId });
  }
  if (params.matchIds) {
    where.push({ id: { in: params.matchIds } });
  }

  return prisma.match.findMany({
    where: where.length ? { AND: where } : undefined,
    take: params.take ?? QUEUE_MATCH_RETURN_LIMIT,
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      status: true,
      createdAt: true,
      chatOpenedAt: true,
      closesAt: true,
      a: true,
      b: true,
      userA: {
        select: {
          id: true,
          email: true,
          planStatus: true,
          membershipActiveUntil: true,
          membershipSource: true,
          phoneVerified: true,
          phoneVerifiedAt: true,
          selfieStatus: true,
          moderationState: true,
          profile: {
            select: {
              displayName: true,
              birthdate: true,
              bio: true,
            },
          },
          valuesMap: {
            select: {
              map: true,
            },
          },
          phoneVerification: {
            select: {
              verifiedAt: true,
            },
          },
        },
      },
      userB: {
        select: {
          id: true,
          email: true,
          planStatus: true,
          membershipActiveUntil: true,
          membershipSource: true,
          phoneVerified: true,
          phoneVerifiedAt: true,
          selfieStatus: true,
          moderationState: true,
          profile: {
            select: {
              displayName: true,
              birthdate: true,
              bio: true,
            },
          },
          valuesMap: {
            select: {
              map: true,
            },
          },
          phoneVerification: {
            select: {
              verifiedAt: true,
            },
          },
        },
      },
      messages: {
        orderBy: { createdAt: 'desc' },
        take: 6,
        select: {
          id: true,
          senderId: true,
          body: true,
          createdAt: true,
        },
      },
      dateStakes: {
        orderBy: { updatedAt: 'desc' },
        take: 1,
        select: {
          id: true,
          status: true,
          amountCents: true,
          currency: true,
          graceWindowHours: true,
          ruleOutcome: true,
          authorizedAt: true,
          releasedAt: true,
          completedAt: true,
          createdAt: true,
          updatedAt: true,
        },
      },
      dates: {
        orderBy: { startsAt: 'desc' },
        take: 1,
        select: {
          id: true,
          status: true,
          activity: true,
          venue: true,
          startsAt: true,
          updatedAt: true,
          responses: {
            orderBy: { updatedAt: 'desc' },
            take: 6,
            select: {
              userId: true,
              viewedAt: true,
              intent: true,
              respondedAt: true,
              updatedAt: true,
            },
          },
          dayOfSignals: {
            orderBy: { updatedAt: 'desc' },
            take: 6,
            select: {
              userId: true,
              viewedAt: true,
              kind: true,
              signaledAt: true,
              updatedAt: true,
            },
          },
          outcomeResolutions: {
            orderBy: { updatedAt: 'desc' },
            take: 6,
            select: {
              userId: true,
              viewedAt: true,
              intent: true,
              respondedAt: true,
              updatedAt: true,
            },
          },
          nextStepDecisions: {
            orderBy: { updatedAt: 'desc' },
            take: 6,
            select: {
              userId: true,
              viewedAt: true,
              intent: true,
              respondedAt: true,
              updatedAt: true,
            },
          },
          feedbacks: {
            orderBy: { createdAt: 'desc' },
            take: 6,
            select: {
              fromUser: true,
              scores: true,
              notes: true,
              createdAt: true,
            },
          },
        },
      },
    },
  });
}

type QueueMatchCandidateScan = {
  matches: RichMatchRecord[];
  totalCandidateMatches: number;
};

function appendUniqueMatchIds(target: string[], seen: Set<string>, ids: string[]): void {
  for (const id of ids) {
    if (target.length >= QUEUE_MATCH_SCAN_LIMIT) {
      return;
    }
    if (!seen.has(id)) {
      seen.add(id);
      target.push(id);
    }
  }
}

async function loadQueueMatchCandidateScan(now = new Date()): Promise<QueueMatchCandidateScan> {
  const staleBefore = new Date(now.getTime() - COOLED_ACTIVITY_DAYS * 24 * 60 * 60 * 1000);
  const [
    totalCandidateMatches,
    openActions,
    safetyMatches,
    recoveryMatches,
    staleMatches,
    recentMatches,
  ] = await Promise.all([
    prisma.match.count(),
    prisma.conciergeAction.findMany({
      where: {
        status: { in: ACTIVE_CONCIERGE_ACTION_STATUSES },
      },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
      take: QUEUE_MATCH_SCAN_LIMIT,
      select: {
        targetType: true,
        targetId: true,
        status: true,
      },
    }),
    prisma.match.findMany({
      where: QUEUE_SAFETY_MATCH_WHERE,
      orderBy: { createdAt: 'desc' },
      take: QUEUE_MATCH_SCAN_LIMIT,
      select: { id: true },
    }),
    prisma.match.findMany({
      where: QUEUE_RECOVERY_MATCH_WHERE,
      orderBy: { createdAt: 'desc' },
      take: QUEUE_MATCH_SCAN_LIMIT,
      select: { id: true },
    }),
    prisma.match.findMany({
      where: {
        status: 'chat_open',
        createdAt: { lt: staleBefore },
        messages: {
          none: {
            createdAt: { gte: staleBefore },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
      take: QUEUE_MATCH_SCAN_LIMIT,
      select: { id: true },
    }),
    prisma.match.findMany({
      orderBy: { createdAt: 'desc' },
      take: QUEUE_MATCH_SCAN_LIMIT,
      select: { id: true },
    }),
  ]);

  const openActionMemberIds = Array.from(
    new Set(
      openActions
        .filter((action) => action.targetType === 'member')
        .map((action) => action.targetId),
    ),
  );
  const openActionMemberMatches = openActionMemberIds.length
    ? await prisma.match.findMany({
        where: {
          OR: [{ a: { in: openActionMemberIds } }, { b: { in: openActionMemberIds } }],
        },
        orderBy: { createdAt: 'desc' },
        take: QUEUE_MATCH_SCAN_LIMIT,
        select: { id: true },
      })
    : [];

  const safetyActionMatchIds = openActions
    .filter((action) => action.targetType === 'match' && action.status === 'safety_review')
    .map((action) => action.targetId);
  const otherOpenActionMatchIds = openActions
    .filter((action) => action.targetType === 'match' && action.status !== 'safety_review')
    .map((action) => action.targetId);
  const candidateIds: string[] = [];
  const seenCandidateIds = new Set<string>();

  appendUniqueMatchIds(candidateIds, seenCandidateIds, safetyActionMatchIds);
  appendUniqueMatchIds(
    candidateIds,
    seenCandidateIds,
    safetyMatches.map((match) => match.id),
  );
  appendUniqueMatchIds(candidateIds, seenCandidateIds, otherOpenActionMatchIds);
  appendUniqueMatchIds(
    candidateIds,
    seenCandidateIds,
    openActionMemberMatches.map((match) => match.id),
  );
  appendUniqueMatchIds(
    candidateIds,
    seenCandidateIds,
    recoveryMatches.map((match) => match.id),
  );
  appendUniqueMatchIds(
    candidateIds,
    seenCandidateIds,
    staleMatches.map((match) => match.id),
  );
  appendUniqueMatchIds(
    candidateIds,
    seenCandidateIds,
    recentMatches.map((match) => match.id),
  );

  const matches = candidateIds.length
    ? await loadMatchRecords({ matchIds: candidateIds, take: QUEUE_MATCH_SCAN_LIMIT })
    : [];

  return {
    matches,
    totalCandidateMatches,
  };
}

async function loadOpenModerationCounts(userIds: string[]): Promise<Map<string, number>> {
  if (!userIds.length) {
    return new Map();
  }

  const rows = await prisma.moderationCase.groupBy({
    by: ['subjectUserId'],
    where: {
      subjectUserId: { in: userIds },
      resolvedAt: null,
    },
    _count: {
      _all: true,
    },
  });

  return new Map(rows.map((row) => [row.subjectUserId, row._count._all] as const));
}

async function loadConciergeActions(params: {
  memberIds: string[];
  matchIds: string[];
}): Promise<ConciergeAction[]> {
  const filters: Prisma.ConciergeActionWhereInput[] = [];
  if (params.memberIds.length) {
    filters.push({
      targetType: 'member',
      targetId: { in: params.memberIds },
    });
  }
  if (params.matchIds.length) {
    filters.push({
      targetType: 'match',
      targetId: { in: params.matchIds },
    });
  }

  if (!filters.length) {
    return [];
  }

  return prisma.conciergeAction.findMany({
    where: {
      OR: filters,
    },
    orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
  });
}

async function buildMemberDossier(memberId: string): Promise<BaseMemberDossier | null> {
  try {
    const operatorContext = await buildConciergeOperatorContext({ userId: memberId });
    const memberBasics = await prisma.user.findUnique({
      where: { id: memberId },
      select: {
        valuesMap: {
          select: {
            map: true,
          },
        },
        profile: {
          select: {
            bio: true,
          },
        },
        phoneVerifiedAt: true,
        phoneVerification: {
          select: {
            verifiedAt: true,
          },
        },
      },
    });
    const memberMatches = await loadMatchRecords({ userId: memberId, take: MEMBER_MATCH_LIMIT });
    const openModerationCases = await prisma.moderationCase.count({
      where: {
        subjectUserId: memberId,
        resolvedAt: null,
      },
    });

    const relatedMatches = memberMatches.map((match) => {
      const partner =
        match.a === memberId ? buildParticipant(match.userB) : buildParticipant(match.userA);
      const lastMessage = match.messages[0];
      const introWindowClosed = Boolean(
        match.closesAt && match.closesAt <= new Date() && !lastMessage,
      );
      const lastActivityAt = computeLastActivityAt(match);
      return {
        matchId: match.id,
        partnerId: match.a === memberId ? match.b : match.a,
        partnerName: partner?.displayName ?? 'Member',
        status: match.status ?? 'unknown',
        lastActivityAt: lastActivityAt.toISOString(),
        introWindowClosed,
        unread: Boolean(lastMessage && lastMessage.senderId !== memberId),
        messageCount: match.messages.length,
        plan: serializePlan(match),
        dateStake: serializeStake(match),
        warmIntroLoop: null,
        followThrough: null,
      };
    });

    const recentOutcomeHighlights = relatedMatches
      .flatMap((match) =>
        (match.plan?.feedbacks ?? [])
          .filter((feedback) => feedback.memberId === memberId)
          .map((feedback) => ({
            matchId: match.matchId,
            partnerName: match.partnerName,
            planStartsAt: match.plan?.startsAt ?? null,
            submittedAt: feedback.submittedAt,
            followUpInterest: feedback.followUpInterest,
            connection: feedback.connection,
            logistics: feedback.logistics,
            feltSafe: feedback.feltSafe,
            notes: feedback.notes,
          })),
      )
      .sort(
        (left, right) =>
          new Date(right.submittedAt).getTime() - new Date(left.submittedAt).getTime(),
      )
      .slice(0, 3);

    const activeConversationCount = relatedMatches.filter(
      (match) => match.status === 'chat_open' && match.messageCount > 0,
    ).length;
    const cooledConversationCount = relatedMatches.filter(
      (match) =>
        match.status === 'chat_open' &&
        match.messageCount > 0 &&
        isCooled(match.lastActivityAt ? new Date(match.lastActivityAt) : null),
    ).length;
    const pendingPlanCount = relatedMatches.filter(
      (match) => match.plan && !match.plan.isPast,
    ).length;
    const pendingReflectionCount = relatedMatches.filter(
      (match) =>
        match.plan?.isPast &&
        (match.plan.feedbacks ?? []).every((feedback) => feedback.memberId !== memberId),
    ).length;
    const lowSafetyReflections = recentOutcomeHighlights.filter(
      (item) => typeof item.feltSafe === 'number' && item.feltSafe <= 2,
    ).length;

    const flags: string[] = [];
    if (operatorContext.actionPlan.relationshipProfile.behavior.reportsAgainst90 > 0) {
      flags.push(
        `${operatorContext.actionPlan.relationshipProfile.behavior.reportsAgainst90} report signal(s) in the last 90 days`,
      );
    }
    if (openModerationCases > 0) {
      flags.push(`${openModerationCases} open moderation case(s)`);
    }
    if (cooledConversationCount >= 2) {
      flags.push('Repeated cooled conversations');
    }
    if (lowSafetyReflections > 0) {
      flags.push('Low-safety private reflection on file');
    }

    const memberMapValue = asRecord(memberBasics?.valuesMap?.map);

    return {
      member: {
        id: operatorContext.support.user.id,
        displayName: operatorContext.support.user.displayName,
        email: operatorContext.support.user.email,
        city: asString(memberMapValue.city),
        state: asString(memberMapValue.state),
        bio: memberBasics?.profile?.bio ?? null,
        launchMode: operatorContext.support.user.launchMode,
        intakeStatus: operatorContext.support.user.intakeStatus,
        membershipTier: operatorContext.support.tierLabel,
        planStatus: operatorContext.support.user.planStatus,
        membershipActiveUntil: operatorContext.support.user.membershipActiveUntil,
        membershipSource: operatorContext.support.user.membershipSource,
        verificationLabel: formatVerificationLabel({
          phoneVerified: operatorContext.support.user.phoneVerified,
          phoneVerifiedAt: memberBasics?.phoneVerifiedAt ?? null,
          phoneVerification: memberBasics?.phoneVerification ?? null,
          selfieStatus: operatorContext.support.user.selfieStatus,
        }),
        phoneVerified: operatorContext.support.user.phoneVerified,
        selfieStatus: operatorContext.support.user.selfieStatus,
        faceCheckStatus: operatorContext.support.faceCheck.status,
        moderationState: operatorContext.support.user.moderationState,
        profileReadinessPercent: operatorContext.support.profileReadinessPercent,
      },
      snapshotSummary: operatorContext.support.snapshotSummary,
      relationshipProfile: {
        band: operatorContext.actionPlan.relationshipProfile.band,
        overallScore: operatorContext.actionPlan.relationshipProfile.overallScore,
        trustScore: operatorContext.actionPlan.relationshipProfile.trustScore,
        outcomeScore: operatorContext.actionPlan.relationshipProfile.outcomeScore,
        summaryBullets: operatorContext.actionPlan.relationshipProfile.summaryBullets,
        behavior: operatorContext.actionPlan.relationshipProfile.behavior,
      },
      counts: {
        totalMatches: relatedMatches.length,
        activeConversationCount,
        cooledConversationCount,
        pendingPlanCount,
        pendingReflectionCount,
        unreadMatches: operatorContext.support.counts.unreadMessages,
        reportsAgainst90: operatorContext.actionPlan.relationshipProfile.behavior.reportsAgainst90,
        openModerationCases,
      },
      flags,
      nextBestActions: operatorContext.actionPlan.nextBestActions.slice(0, 3).map((action) => ({
        key: action.key,
        title: action.title,
        detail: action.detail,
        conciergeMode: action.conciergeMode,
        ctaPath: action.ctaPath,
      })),
      recentOutcomeHighlights,
      relatedMatches,
      warmIntroLoops: [],
      followThrough: null,
    };
  } catch (error) {
    if (error instanceof Error && error.message === 'user_not_found') {
      return null;
    }
    throw error;
  }
}

async function buildMatchDossier(matchId: string): Promise<BaseMatchDossier | null> {
  const [match] = await loadMatchRecords({ matchId, take: 1 });
  if (!match) {
    return null;
  }

  const participants = [buildParticipant(match.userA), buildParticipant(match.userB)].filter(
    (value): value is MatchParticipant => Boolean(value),
  );
  const participantIds = participants.map((participant) => participant.id);
  const pairReportCount = participantIds.length
    ? await prisma.report.count({
        where: {
          reporter: { in: participantIds },
          reported: { in: participantIds },
        },
      })
    : 0;
  const openModerationCases = participantIds.length
    ? await prisma.moderationCase.count({
        where: {
          subjectUserId: { in: participantIds },
          resolvedAt: null,
        },
      })
    : 0;
  const chemistryInfluence = await loadMatchChemistryInfluenceSummaries(participants);

  const lastMessage = match.messages[0];
  const nameById = new Map(
    participants.map((participant) => [participant.id, participant.displayName]),
  );
  return {
    match: {
      matchId: match.id,
      status: match.status ?? 'unknown',
      createdAt: match.createdAt.toISOString(),
      chatOpenedAt: toIso(match.chatOpenedAt),
      closesAt: toIso(match.closesAt),
      introWindowClosed: Boolean(match.closesAt && match.closesAt <= new Date() && !lastMessage),
      lastActivityAt: computeLastActivityAt(match).toISOString(),
    },
    members: participants,
    conversation: {
      messageCount: match.messages.length,
      reciprocalExchange: hasReciprocalMessages(match.messages),
      lastMessage: lastMessage
        ? {
            senderId: lastMessage.senderId,
            senderName: nameById.get(lastMessage.senderId) ?? 'Member',
            text: lastMessage.body,
            createdAt: lastMessage.createdAt.toISOString(),
          }
        : null,
    },
    plan: serializePlan(match),
    dateStake: serializeStake(match),
    warmIntroLoop: null,
    chemistryInfluence,
    followThrough: null,
    experiments: [],
    safety: {
      pairReportCount,
      openModerationCases,
    },
  };
}

export async function buildAdminConciergeWorkspace(
  params: WorkspaceParams,
): Promise<AdminConciergeWorkspace> {
  const queueCandidateScan = await loadQueueMatchCandidateScan();
  const queueMatches = queueCandidateScan.matches;
  const baseQueueMembers = buildQueueMembers(queueMatches);
  const baseQueueMatches = buildQueueMatches(queueMatches);
  const queueMatchIds = new Set(baseQueueMatches.map((item) => item.matchId));
  let selectedMatchId =
    params.matchId && params.matchId.trim().length > 0
      ? params.matchId.trim()
      : (baseQueueMatches[0]?.matchId ?? null);

  let selectedMatch = selectedMatchId
    ? (queueMatches.find((match) => match.id === selectedMatchId) ?? null)
    : null;
  if (selectedMatchId && !selectedMatch && !queueMatchIds.has(selectedMatchId)) {
    selectedMatch = (await loadMatchRecords({ matchId: selectedMatchId, take: 1 }))[0] ?? null;
  }
  if (!selectedMatch && queueMatches[0]) {
    selectedMatch = queueMatches[0];
    selectedMatchId = queueMatches[0].id;
  }

  let selectedMemberId =
    params.memberId && params.memberId.trim().length > 0 ? params.memberId.trim() : null;
  if (!selectedMemberId && selectedMatch) {
    selectedMemberId = selectedMatch.a ?? selectedMatch.b ?? null;
  }
  if (!selectedMemberId) {
    selectedMemberId = baseQueueMembers[0]?.id ?? null;
  }

  const memberIds = Array.from(
    new Set([
      ...baseQueueMembers.map((item) => item.id),
      ...(selectedMemberId ? [selectedMemberId] : []),
      ...(selectedMatch
        ? [selectedMatch.a, selectedMatch.b].filter((value): value is string => Boolean(value))
        : []),
    ]),
  );
  const matchIds = Array.from(
    new Set([
      ...baseQueueMatches.map((item) => item.matchId),
      ...(selectedMatchId ? [selectedMatchId] : []),
    ]),
  );

  const [memberBase, matchBase, openModerationCounts, conciergeActions] = await Promise.all([
    selectedMemberId ? buildMemberDossier(selectedMemberId) : Promise.resolve(null),
    selectedMatchId ? buildMatchDossier(selectedMatchId) : Promise.resolve(null),
    loadOpenModerationCounts(memberIds),
    loadConciergeActions({ memberIds, matchIds }),
  ]);

  const groupedActions = groupActionsByTarget(conciergeActions);
  const matchRecordById = new Map(queueMatches.map((record) => [record.id, record] as const));
  if (selectedMatch && !matchRecordById.has(selectedMatch.id)) {
    matchRecordById.set(selectedMatch.id, selectedMatch);
  }

  const warmIntroLoopByMatch = new Map<string, WarmIntroLoopSummary>();
  for (const [matchId, matchRecord] of matchRecordById) {
    const actions = groupedActions.matches.get(matchId) ?? [];
    const latestWarmIntroAction =
      actions.find((action) => action.actionType === WARM_INTRO_ACTION_TYPE) ?? null;
    const latestGuidedNudgeAction = pickCurrentGuidedNudgeAction(actions);
    const warmIntro = latestWarmIntroAction
      ? serializeWarmIntroPacket(latestWarmIntroAction)
      : null;
    const guidedNudge = latestGuidedNudgeAction
      ? serializeGuidedNudge(latestGuidedNudgeAction)
      : null;
    const loop = buildWarmIntroLoopSummary({
      match: matchRecord,
      warmIntro,
      guidedNudge,
    });
    if (loop) {
      warmIntroLoopByMatch.set(matchId, loop);
    }
  }

  const matchFollowThroughByMatch = new Map<string, MatchFollowThroughSummary>();
  for (const [matchId, matchRecord] of matchRecordById) {
    const participantIds = [matchRecord.a, matchRecord.b].filter((value): value is string =>
      Boolean(value),
    );
    const openCaseCount = participantIds.reduce(
      (sum, participantId) => sum + (openModerationCounts.get(participantId) ?? 0),
      0,
    );
    const selectedPairReportCount =
      matchBase?.match.matchId === matchId ? matchBase.safety.pairReportCount : 0;
    const plan = serializePlan(matchRecord);
    const dateStake = serializeStake(matchRecord);
    const lastMessage = matchRecord.messages[0];
    const introWindowClosed = Boolean(
      matchRecord.closesAt && matchRecord.closesAt <= new Date() && !lastMessage,
    );
    const summary = buildMatchFollowThroughSummary(
      buildFollowThroughMatchContext({
        matchId,
        label: buildMatchLabel(matchRecord),
        matchStatus: matchRecord.status ?? 'unknown',
        chatOpenedAt: toIso(matchRecord.chatOpenedAt),
        introWindowClosed,
        lastActivityAt: computeLastActivityAt(matchRecord).toISOString(),
        messageCount: matchRecord.messages.length,
        participantCount: participantIds.length,
        pairReportCount: selectedPairReportCount,
        openModerationCases: openCaseCount,
        warmIntroLoop: warmIntroLoopByMatch.get(matchId) ?? null,
        plan,
        dateStake,
      }),
    );
    matchFollowThroughByMatch.set(matchId, summary);
  }

  const enhancedMemberBase = memberBase
    ? {
        ...memberBase,
        relatedMatches: memberBase.relatedMatches.map((relatedMatch) => {
          const warmIntroLoop = warmIntroLoopByMatch.get(relatedMatch.matchId) ?? null;
          const followThrough =
            matchFollowThroughByMatch.get(relatedMatch.matchId) ??
            buildMatchFollowThroughSummary(
              buildFollowThroughMatchContext({
                matchId: relatedMatch.matchId,
                label: `${memberBase.member.displayName} + ${relatedMatch.partnerName}`,
                matchStatus: relatedMatch.status,
                chatOpenedAt: null,
                introWindowClosed: relatedMatch.introWindowClosed,
                lastActivityAt: relatedMatch.lastActivityAt,
                messageCount: relatedMatch.messageCount,
                participantCount: 2,
                pairReportCount: 0,
                openModerationCases: memberBase.counts.openModerationCases,
                warmIntroLoop,
                plan: relatedMatch.plan,
                dateStake: relatedMatch.dateStake,
              }),
            );
          return {
            ...relatedMatch,
            warmIntroLoop,
            followThrough,
          };
        }),
        warmIntroLoops: memberBase.relatedMatches
          .map((relatedMatch) => {
            const loop = warmIntroLoopByMatch.get(relatedMatch.matchId);
            if (!loop) {
              return null;
            }
            return {
              matchId: relatedMatch.matchId,
              partnerName: relatedMatch.partnerName,
              label: loop.label,
              summary: loop.summary,
            };
          })
          .filter(
            (
              entry,
            ): entry is {
              matchId: string;
              partnerName: string;
              label: string;
              summary: string;
            } => Boolean(entry),
          ),
        followThrough: null,
      }
    : null;

  const enhancedMatchBase = matchBase
    ? {
        ...matchBase,
        warmIntroLoop: warmIntroLoopByMatch.get(matchBase.match.matchId) ?? null,
        followThrough:
          matchFollowThroughByMatch.get(matchBase.match.matchId) ??
          buildMatchFollowThroughSummary(
            buildFollowThroughMatchContext({
              matchId: matchBase.match.matchId,
              label: matchBase.members.map((item) => item.displayName).join(' + '),
              matchStatus: matchBase.match.status,
              chatOpenedAt: matchBase.match.chatOpenedAt,
              introWindowClosed: matchBase.match.introWindowClosed,
              lastActivityAt: matchBase.match.lastActivityAt,
              messageCount: matchBase.conversation.messageCount,
              participantCount: matchBase.members.length,
              pairReportCount: matchBase.safety.pairReportCount,
              openModerationCases: matchBase.safety.openModerationCases,
              warmIntroLoop: warmIntroLoopByMatch.get(matchBase.match.matchId) ?? null,
              plan: matchBase.plan,
              dateStake: matchBase.dateStake,
            }),
          ),
      }
    : null;

  const enhancedMember = enhancedMemberBase
    ? {
        ...enhancedMemberBase,
        followThrough: buildMemberFollowThroughSummary({
          memberId: enhancedMemberBase.member.id,
          displayName: enhancedMemberBase.member.displayName,
          activeConversationCount: enhancedMemberBase.counts.activeConversationCount,
          pendingPlanCount: enhancedMemberBase.counts.pendingPlanCount,
          pendingReflectionCount: enhancedMemberBase.counts.pendingReflectionCount,
          cooledConversationCount: enhancedMemberBase.counts.cooledConversationCount,
          openModerationCases: enhancedMemberBase.counts.openModerationCases,
          relatedMatches: enhancedMemberBase.relatedMatches.map((relatedMatch) => ({
            matchId: relatedMatch.matchId,
            partnerName: relatedMatch.partnerName,
            lastActivityAt: relatedMatch.lastActivityAt,
            followThrough: relatedMatch.followThrough,
          })),
        }),
      }
    : null;

  const queueMembers = baseQueueMembers
    .map((item) => {
      const actions = groupedActions.members.get(item.id) ?? [];
      const latestAction = actions[0] ?? null;
      const openCaseCount = openModerationCounts.get(item.id) ?? 0;
      const relatedLoop = item.relatedMatchId
        ? (warmIntroLoopByMatch.get(item.relatedMatchId) ?? null)
        : null;
      const relatedMatchRecord =
        item.relatedMatchId && matchRecordById.get(item.relatedMatchId)
          ? matchRecordById.get(item.relatedMatchId)!
          : null;
      const relatedPlan = relatedMatchRecord ? serializePlan(relatedMatchRecord) : null;
      const relatedDateStake = relatedMatchRecord ? serializeStake(relatedMatchRecord) : null;
      const relatedFollowThrough =
        item.relatedMatchId && matchFollowThroughByMatch.get(item.relatedMatchId)
          ? matchFollowThroughByMatch.get(item.relatedMatchId)!
          : relatedMatchRecord
            ? buildMatchFollowThroughSummary(
                buildFollowThroughMatchContext({
                  matchId: relatedMatchRecord.id,
                  label: buildMatchLabel(relatedMatchRecord),
                  matchStatus: relatedMatchRecord.status ?? 'unknown',
                  chatOpenedAt: toIso(relatedMatchRecord.chatOpenedAt),
                  introWindowClosed: Boolean(
                    relatedMatchRecord.closesAt &&
                    relatedMatchRecord.closesAt <= new Date() &&
                    !relatedMatchRecord.messages[0],
                  ),
                  lastActivityAt: computeLastActivityAt(relatedMatchRecord).toISOString(),
                  messageCount: relatedMatchRecord.messages.length,
                  participantCount: [relatedMatchRecord.a, relatedMatchRecord.b].filter(
                    (value): value is string => Boolean(value),
                  ).length,
                  pairReportCount: 0,
                  openModerationCases: openCaseCount,
                  warmIntroLoop: relatedLoop,
                  plan: relatedPlan,
                  dateStake: relatedDateStake,
                }),
              )
            : null;
      const followThrough = buildMemberFollowThroughSummary({
        memberId: item.id,
        displayName: item.displayName,
        activeConversationCount: item.activeConversationCount,
        pendingPlanCount: item.pendingPlanCount,
        pendingReflectionCount:
          relatedPlan?.isPast && (relatedPlan.feedbacks.length ?? 0) === 0 ? 1 : 0,
        cooledConversationCount: item.cooledConversationCount,
        openModerationCases: openCaseCount,
        relatedMatches:
          item.relatedMatchId && relatedFollowThrough
            ? [
                {
                  matchId: item.relatedMatchId,
                  partnerName: relatedMatchRecord ? buildMatchLabel(relatedMatchRecord) : 'Match',
                  lastActivityAt: relatedMatchRecord
                    ? computeLastActivityAt(relatedMatchRecord).toISOString()
                    : null,
                  followThrough: relatedFollowThrough,
                },
              ]
            : [],
      });

      return {
        ...item,
        queueState: buildQueueStateFromFollowThrough({
          summary: followThrough,
          latestAction,
          actionCount: actions.length,
        }),
        warmIntroLoop: relatedLoop,
        followThrough,
      };
    })
    .sort((left, right) => {
      const priorityDiff = compareQueuePriority(
        left.queueState.priority,
        right.queueState.priority,
      );
      if (priorityDiff !== 0) {
        return priorityDiff;
      }
      const leftTime = left.queueState.lastTouchedAt
        ? new Date(left.queueState.lastTouchedAt).getTime()
        : 0;
      const rightTime = right.queueState.lastTouchedAt
        ? new Date(right.queueState.lastTouchedAt).getTime()
        : 0;
      if (rightTime !== leftTime) {
        return rightTime - leftTime;
      }
      return left.displayName.localeCompare(right.displayName);
    });

  const queueMatchesWithState = baseQueueMatches
    .map((item) => {
      const matchRecord =
        queueMatches.find((record) => record.id === item.matchId) ?? selectedMatch ?? null;
      const actions = groupedActions.matches.get(item.matchId) ?? [];
      const latestAction = actions[0] ?? null;
      const warmIntroLoop = warmIntroLoopByMatch.get(item.matchId) ?? null;
      const participantIds = [matchRecord?.a, matchRecord?.b].filter((value): value is string =>
        Boolean(value),
      );
      const openCaseCount = participantIds.reduce(
        (sum, participantId) => sum + (openModerationCounts.get(participantId) ?? 0),
        0,
      );
      const plan = matchRecord ? serializePlan(matchRecord) : null;
      const dateStake = matchRecord ? serializeStake(matchRecord) : null;
      const followThrough =
        matchFollowThroughByMatch.get(item.matchId) ??
        (matchRecord
          ? buildMatchFollowThroughSummary(
              buildFollowThroughMatchContext({
                matchId: item.matchId,
                label: item.label,
                matchStatus: item.status,
                chatOpenedAt: toIso(matchRecord.chatOpenedAt),
                introWindowClosed: Boolean(
                  matchRecord.closesAt &&
                  matchRecord.closesAt <= new Date() &&
                  !matchRecord.messages[0],
                ),
                lastActivityAt: matchRecord
                  ? computeLastActivityAt(matchRecord).toISOString()
                  : item.lastActivityAt,
                messageCount: item.messageCount,
                participantCount: participantIds.length,
                pairReportCount: 0,
                openModerationCases: openCaseCount,
                warmIntroLoop,
                plan,
                dateStake,
              }),
            )
          : null);

      return {
        ...item,
        queueState: buildQueueStateFromFollowThrough({
          summary: followThrough,
          latestAction,
          actionCount: actions.length,
        }),
        warmIntroLoop,
        followThrough,
      };
    })
    .sort((left, right) => {
      const priorityDiff = compareQueuePriority(
        left.queueState.priority,
        right.queueState.priority,
      );
      if (priorityDiff !== 0) {
        return priorityDiff;
      }
      const leftTime = left.queueState.lastTouchedAt
        ? new Date(left.queueState.lastTouchedAt).getTime()
        : 0;
      const rightTime = right.queueState.lastTouchedAt
        ? new Date(right.queueState.lastTouchedAt).getTime()
        : 0;
      if (rightTime !== leftTime) {
        return rightTime - leftTime;
      }
      return left.label.localeCompare(right.label);
    });

  const matchExperimentActivity =
    enhancedMatchBase && enhancedMatchBase.members.length
      ? await loadJourneyExperimentActivitySummaries({
          userIds: enhancedMatchBase.members.map((memberItem) => memberItem.id),
          keys: MATCH_JOURNEY_EXPERIMENT_KEYS,
        })
      : new Map<string, JourneyExperimentActivitySummary[]>();
  const matchExperiments = enhancedMatchBase
    ? buildAdminJourneyExperimentSummaries({
        userIds: enhancedMatchBase.members.map((memberItem) => memberItem.id),
        labelByUserId: new Map(
          enhancedMatchBase.members.map((memberItem) => [memberItem.id, memberItem.displayName]),
        ),
        activityByUserId: matchExperimentActivity,
      })
    : [];
  const queueStrategyActivity = params.viewerAdminId
    ? await loadJourneyExperimentActivitySummaries({
        userIds: [params.viewerAdminId],
        keys: ['concierge_queue_strategy_v1'],
      })
    : new Map<string, JourneyExperimentActivitySummary[]>();
  const queueStrategyExperiment =
    params.viewerAdminId && queueStrategyActivity.has(params.viewerAdminId)
      ? buildAdminJourneyExperimentSummaries({
          userIds: [params.viewerAdminId],
          labelByUserId: new Map([[params.viewerAdminId, 'Operator']]),
          activityByUserId: queueStrategyActivity,
        })[0] ?? null
      : null;

  const member = enhancedMember
    ? {
        ...enhancedMember,
        queueState: buildQueueStateFromFollowThrough({
          summary: enhancedMember.followThrough,
          latestAction: (groupedActions.members.get(enhancedMember.member.id) ?? [])[0] ?? null,
          actionCount: groupedActions.members.get(enhancedMember.member.id)?.length ?? 0,
        }),
      }
    : null;

  const match = enhancedMatchBase
    ? {
        ...enhancedMatchBase,
        experiments: matchExperiments,
        queueState: buildQueueStateFromFollowThrough({
          summary: enhancedMatchBase.followThrough,
          latestAction:
            (groupedActions.matches.get(enhancedMatchBase.match.matchId) ?? [])[0] ?? null,
          actionCount: groupedActions.matches.get(enhancedMatchBase.match.matchId)?.length ?? 0,
        }),
      }
    : null;

  const memberActionIds = new Set(
    (groupedActions.members.get(member?.member.id ?? '') ?? []).map((action) => action.id),
  );
  const matchActionIds = new Set(
    (groupedActions.matches.get(match?.match.matchId ?? '') ?? []).map((action) => action.id),
  );
  const selectedActionIds = Array.from(new Set([...memberActionIds, ...matchActionIds]));
  const selectedActionAudits = selectedActionIds.length
    ? await prisma.adminAudit.findMany({
        where: {
          entityType: 'concierge_action',
          entityId: { in: selectedActionIds },
        },
        orderBy: { createdAt: 'desc' },
        take: 60,
      })
    : [];
  const serializedActionAudits = serializeConciergeActionTimeline(selectedActionAudits);
  const memberTimelineMatchIds = Array.from(
    new Set(member?.relatedMatches.map((relatedMatch) => relatedMatch.matchId) ?? []),
  );
  const selectedTimelineMatchIds = Array.from(
    new Set([
      ...memberTimelineMatchIds,
      ...(match?.match.matchId ? [match.match.matchId] : []),
      ...(selectedMatchId ? [selectedMatchId] : []),
    ]),
  );
  const selectedMatchAudits = selectedTimelineMatchIds.length
    ? await prisma.adminAudit.findMany({
        where: {
          entityType: 'match',
          entityId: { in: selectedTimelineMatchIds },
          action: { in: Array.from(MATCH_RESPONSE_TIMELINE_EVENTS) },
        },
        orderBy: { createdAt: 'desc' },
        take: 60,
      })
    : [];
  const serializedMatchAudits = serializeMatchAuditTimeline(selectedMatchAudits);
  const memberTimeline = [
    ...serializedActionAudits.filter((event) => memberActionIds.has(event.actionId)),
  ]
    .concat(
      serializedMatchAudits.filter(
        (event) => event.targetId != null && memberTimelineMatchIds.includes(event.targetId),
      ),
    )
    .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())
    .slice(0, 60);
  const matchTimeline = [
    ...serializedActionAudits.filter((event) => matchActionIds.has(event.actionId)),
  ]
    .concat(
      serializedMatchAudits.filter(
        (event) =>
          event.targetId != null &&
          event.targetId === (match?.match.matchId ?? selectedMatchId ?? null),
      ),
    )
    .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())
    .slice(0, 60);

  const returnedQueueMembers = queueMembers.slice(0, QUEUE_MEMBER_RETURN_LIMIT);
  const returnedQueueMatches = queueMatchesWithState.slice(0, QUEUE_MATCH_RETURN_LIMIT);
  const queue = {
    coverage: {
      totalCandidateMatches: queueCandidateScan.totalCandidateMatches,
      scannedMatches: queueMatches.length,
      returnedMatches: returnedQueueMatches.length,
      returnedMembers: returnedQueueMembers.length,
      scanLimit: QUEUE_MATCH_SCAN_LIMIT,
      matchReturnLimit: QUEUE_MATCH_RETURN_LIMIT,
      memberReturnLimit: QUEUE_MEMBER_RETURN_LIMIT,
      scanTruncated: queueCandidateScan.totalCandidateMatches > queueMatches.length,
      returnTruncated:
        queueMatchesWithState.length > returnedQueueMatches.length ||
        queueMembers.length > returnedQueueMembers.length,
    },
    bucketCounts: buildBucketCounts(returnedQueueMembers, returnedQueueMatches),
    members: returnedQueueMembers,
    matches: returnedQueueMatches,
  };

  return {
    generatedAt: new Date().toISOString(),
    viewerAdminId: params.viewerAdminId ?? null,
    experiments: {
      queueStrategy: queueStrategyExperiment,
    },
    queue,
    selectedMemberId: member?.member.id ?? selectedMemberId ?? null,
    selectedMatchId: match?.match.matchId ?? selectedMatchId ?? null,
    member,
    match,
    actions: {
      member: buildActionPanel(
        'member',
        member?.member.id ?? selectedMemberId ?? null,
        groupedActions.members.get(member?.member.id ?? selectedMemberId ?? '') ?? [],
        memberTimeline,
      ),
      match: buildActionPanel(
        'match',
        match?.match.matchId ?? selectedMatchId ?? null,
        groupedActions.matches.get(match?.match.matchId ?? selectedMatchId ?? '') ?? [],
        matchTimeline,
      ),
    },
  };
}
