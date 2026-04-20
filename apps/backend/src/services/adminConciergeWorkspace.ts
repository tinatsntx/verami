import { type ConciergeAction, type Prisma } from '../prismaClient';
import { prisma } from '../db/prisma';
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
import { isPhoneVerified } from './phoneVerificationState';

type WorkspaceParams = {
  memberId?: string | null;
  matchId?: string | null;
  viewerAdminId?: string | null;
};

type ConciergeQueueBucket = 'needs_action' | 'waiting_on_member' | 'resolved' | 'safety_review';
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

type WarmIntroLoopStatus = WarmIntroResolutionStatus;

type WarmIntroLoopMemberState = {
  memberId: string;
  memberName: string;
  memberSide: WarmIntroMemberSide;
  lifecycleStatus: WarmIntroMemberLifecycleStatus;
  responseIntent: 'interested' | 'need_help' | 'not_now' | 'pass' | null;
  viewedAt: string | null;
  respondedAt: string | null;
};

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
  queue: {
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

function warmIntroLoopLabel(status: WarmIntroLoopStatus): string {
  if (status === 'intro_help_requested') {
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

function warmIntroQueueOverride(loop: WarmIntroLoopSummary | null): {
  bucket: ConciergeQueueBucket;
  priority: ConciergeQueuePriority;
  reasonSummary: string;
} | null {
  if (!loop) {
    return null;
  }

  if (loop.status === 'intro_help_requested') {
    return {
      bucket: 'needs_action',
      priority: 'high',
      reasonSummary: loop.summary,
    };
  }
  if (loop.status === 'intro_mutual_interest' || loop.status === 'opener_ready') {
    return {
      bucket: 'needs_action',
      priority: 'normal',
      reasonSummary: loop.summary,
    };
  }
  if (loop.status === 'intro_pending_response' || loop.status === 'intro_waiting_on_other_member') {
    return {
      bucket: 'waiting_on_member',
      priority: 'normal',
      reasonSummary: loop.summary,
    };
  }
  return {
    bucket: 'resolved',
    priority: 'light',
    reasonSummary: loop.summary,
  };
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
              ? `${name} asked for opener help, and a guided draft is already on file.`
              : `${name} asked for opener help, and concierge still owes an assistive draft.`,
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

  return {
    packetId: warmIntro.id,
    status: resolution.status,
    label: warmIntroLoopLabel(resolution.status),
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

const QUEUE_MATCH_LIMIT = 8;
const MEMBER_MATCH_LIMIT = 8;
const COOLED_ACTIVITY_DAYS = 4;

function emptyBucketCounts(): ConciergeBucketCounts {
  return {
    needs_action: 0,
    waiting_on_member: 0,
    resolved: 0,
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

function deriveQueueState(params: {
  latestAction: ConciergeAction | null;
  actionCount: number;
  lastTouchedAt: Date | null;
  hasSafetySignal: boolean;
  hasOpenWork: boolean;
  defaultReason: string;
  waitingReason?: string;
  resolvedReason?: string;
  safetyReason?: string;
  override?: {
    bucket: ConciergeQueueBucket;
    priority: ConciergeQueuePriority;
    reasonSummary: string;
  } | null;
}): ConciergeQueueState {
  const {
    latestAction,
    actionCount,
    lastTouchedAt,
    hasSafetySignal,
    hasOpenWork,
    defaultReason,
    waitingReason = 'Waiting on member follow-through before the next operator step.',
    resolvedReason = 'The current thread is stable and no active concierge follow-up is open.',
    safetyReason = 'Safety or moderation review needs an operator decision.',
    override = null,
  } = params;

  let bucket: ConciergeQueueBucket;
  if (latestAction?.status === 'safety_review' || hasSafetySignal) {
    bucket = 'safety_review';
  } else if (override) {
    bucket = override.bucket;
  } else if (latestAction?.status === 'waiting_on_member') {
    bucket = 'waiting_on_member';
  } else if (latestAction?.status === 'resolved' || latestAction?.status === 'closed') {
    bucket = 'resolved';
  } else if (hasOpenWork || latestAction) {
    bucket = 'needs_action';
  } else {
    bucket = 'resolved';
  }

  let priority: ConciergeQueuePriority;
  if (bucket === 'safety_review') {
    priority = 'high';
  } else if (override) {
    priority = override.priority;
  } else if (bucket === 'needs_action') {
    priority = hasOpenWork ? 'normal' : 'light';
  } else if (bucket === 'waiting_on_member') {
    priority = 'normal';
  } else {
    priority = 'light';
  }

  const reasonSummary =
    bucket === 'safety_review'
      ? (latestAction?.summary ?? safetyReason)
      : override
        ? override.reasonSummary
        : bucket === 'waiting_on_member'
          ? (latestAction?.summary ?? waitingReason)
          : bucket === 'resolved'
            ? (latestAction?.summary ?? resolvedReason)
            : (latestAction?.summary ?? defaultReason);

  return {
    bucket,
    priority,
    reasonSummary,
    lastTouchedAt: (latestAction?.updatedAt ?? lastTouchedAt)?.toISOString() ?? null,
    latestAction: serializeConciergeActionSummary(latestAction),
    actionCount,
  };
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

function isActivePlanResponseLoop(loop: PlanResponseLoopSummary | null): boolean {
  if (!loop) {
    return false;
  }
  return !['no_plan_response_needed', 'plan_confirmed', 'conversation_closed'].includes(
    loop.status,
  );
}

function isActiveDateDayLoop(loop: DateDayLoopSummary | null): boolean {
  if (!loop) {
    return false;
  }
  return ![
    'plan_upcoming',
    'all_set_for_plan',
    'post_plan_reflection_ready',
    'conversation_closed',
  ].includes(loop.status);
}

function isActiveOutcomeResolutionLoop(loop: OutcomeResolutionLoopSummary | null): boolean {
  if (!loop) {
    return false;
  }
  return ![
    'no_outcome_resolution_needed',
    'interested_in_second_date',
    'graceful_close',
    'conversation_closed',
  ].includes(loop.status);
}

function isActiveOutcomeAlignmentLoop(loop: OutcomeAlignmentLoopSummary | null): boolean {
  if (!loop) {
    return false;
  }
  return ![
    'no_alignment_needed',
    'mutual_second_date_ready',
    'graceful_close_ready',
    'conversation_closed',
  ].includes(loop.status);
}

function isActiveNextStepLoop(loop: NextStepLoopSummary | null): boolean {
  if (!loop) {
    return false;
  }
  return !['no_next_step_needed', 'conversation_closed'].includes(loop.status);
}

function describePlanResponseLoop(loop: PlanResponseLoopSummary | null): string | null {
  if (!loop) {
    return null;
  }
  if (loop.status === 'needs_new_time') {
    return 'A member asked for a different time before this plan can settle.';
  }
  if (loop.status === 'not_ready_to_confirm') {
    return 'A member wants more chat or is not ready to confirm this plan yet.';
  }
  if (loop.status === 'reconfirming_plan') {
    return 'The plan changed after earlier replies, so at least one member still needs to reconfirm.';
  }
  if (loop.status === 'plan_response_ready') {
    return 'A member has viewed the current plan and still owes a direct response.';
  }
  if (loop.status === 'awaiting_my_plan_response') {
    return 'A member still has not viewed the current plan details.';
  }
  if (loop.status === 'follow_up_after_plan') {
    return 'The scheduled time passed, so the next real signal is private follow-through.';
  }
  if (loop.status === 'plan_confirmed') {
    return 'Both sides have current confirmation on file for this plan.';
  }
  if (loop.status === 'conversation_closed') {
    return 'This conversation is closed, so the plan-response loop is no longer active.';
  }
  return null;
}

function describeDateDayLoop(loop: DateDayLoopSummary | null): string | null {
  if (!loop) {
    return null;
  }
  if (loop.status === 'possible_no_show_help_available') {
    return 'A member reported a possible no-show and concierge support should step in carefully.';
  }
  if (loop.status === 'needs_day_of_help') {
    return 'A member asked for same-day concierge help before the plan settles.';
  }
  if (loop.status === 'running_late_or_change_requested') {
    return 'A member is running late or needs a same-day timing change.';
  }
  if (loop.status === 'day_of_check_in_needed') {
    return 'At least one member still owes a same-day check-in for this plan.';
  }
  if (loop.status === 'all_set_for_plan') {
    return 'Both sides have current same-day confirmation on file for this plan.';
  }
  if (loop.status === 'post_plan_reflection_ready') {
    return 'The scheduled time passed, so the next honest signal is private follow-through.';
  }
  if (loop.status === 'conversation_closed') {
    return 'This conversation is closed, so the date-day loop is no longer active.';
  }
  return 'This upcoming plan is still approaching its date-day check-in window.';
}

function describeOutcomeResolutionLoop(loop: OutcomeResolutionLoopSummary | null): string | null {
  if (!loop) {
    return null;
  }
  if (loop.status === 'safety_follow_up') {
    return 'A member recorded a private safety concern after the plan window and needs support-first follow-up.';
  }
  if (loop.status === 'needs_recovery') {
    return loop.helpRequestedMemberIds.length > 0
      ? 'A member explicitly asked concierge for help after the plan window.'
      : 'The plan did not land cleanly and at least one member needs recovery follow-up.';
  }
  if (loop.status === 'outcome_resolution_ready') {
    return 'A member reviewed the private outcome check-in and still owes a saved answer.';
  }
  if (loop.status === 'awaiting_my_outcome_resolution') {
    return 'A member still has not reviewed the private outcome check-in for the past plan.';
  }
  if (loop.status === 'interested_in_second_date') {
    return 'Both sides privately recorded interest in another date.';
  }
  if (loop.status === 'not_sure_yet') {
    return 'Both sides recorded that they are not sure about the next step yet.';
  }
  if (loop.status === 'graceful_close') {
    return 'The private follow-through points toward a calm close rather than another date.';
  }
  if (loop.status === 'plan_happened') {
    return 'At least one member said the plan happened, but the next-step outcome is not aligned yet.';
  }
  if (loop.status === 'plan_did_not_happen') {
    return 'At least one member said the plan did not happen, so recovery or closure guidance matters more than momentum.';
  }
  if (loop.status === 'conversation_closed') {
    return 'This conversation is closed, so the outcome-resolution loop is no longer active.';
  }
  return null;
}

function describeOutcomeAlignmentLoop(loop: OutcomeAlignmentLoopSummary | null): string | null {
  if (!loop) {
    return null;
  }
  if (loop.status === 'safety_follow_up') {
    return 'The mutual follow-through needs a support-first posture because a private safety concern is on file.';
  }
  if (loop.status === 'needs_concierge_follow_up') {
    return 'The private outcome loop points toward concierge follow-up instead of a fresh second-date push.';
  }
  if (loop.status === 'awaiting_other_outcome') {
    return 'At least one member still has not saved a private post-plan outcome, so mutual next-step guidance is not settled yet.';
  }
  if (loop.status === 'mutual_second_date_ready') {
    return 'Both members privately recorded interest in another date, so a low-pressure second-date bridge is now truthful.';
  }
  if (loop.status === 'mutual_not_sure') {
    return 'Both members landed in a soft-hold zone, so the next operator move should keep pressure low.';
  }
  if (loop.status === 'one_sided_interest') {
    return 'The private outcome loop is asymmetrical, so concierge should avoid presenting this as a clean mutual green light.';
  }
  if (loop.status === 'graceful_close_ready') {
    return 'The mutual follow-through points toward a calm close rather than another date.';
  }
  if (loop.status === 'conversation_closed') {
    return 'This conversation is closed, so the mutual outcome-alignment loop is no longer active.';
  }
  return null;
}

function describeNextStepLoop(loop: NextStepLoopSummary | null): string | null {
  if (!loop) {
    return null;
  }
  if (loop.status === 'safety_follow_up_active') {
    return 'A private safety concern means the next-step loop needs support-first follow-up.';
  }
  if (loop.status === 'concierge_follow_up_available') {
    return 'The post-date picture still needs concierge help before another push or close.';
  }
  if (loop.status === 'graceful_close_recommended') {
    return 'The post-date picture points toward a kind close rather than another date.';
  }
  if (loop.status === 'waiting_on_more_time') {
    return 'At least one member needs more time before the next step should harden.';
  }
  if (loop.status === 'keep_it_light_for_now') {
    return 'The post-date picture supports a lighter follow-up instead of a stronger proposal.';
  }
  if (loop.status === 'ready_for_second_date_proposal') {
    return 'A member already asked for help shaping a low-pressure second-date proposal.';
  }
  if (loop.status === 'second_date_possible') {
    return 'The post-date picture is strong enough for a low-pressure second-date move.';
  }
  return null;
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
  take?: number;
}): Promise<RichMatchRecord[]> {
  const where: Prisma.MatchWhereInput[] = [];
  if (params.userId) {
    where.push({ OR: [{ a: params.userId }, { b: params.userId }] });
  }
  if (params.matchId) {
    where.push({ id: params.matchId });
  }

  return prisma.match.findMany({
    where: where.length ? { AND: where } : undefined,
    take: params.take ?? QUEUE_MATCH_LIMIT,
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
    safety: {
      pairReportCount,
      openModerationCases,
    },
  };
}

export async function buildAdminConciergeWorkspace(
  params: WorkspaceParams,
): Promise<AdminConciergeWorkspace> {
  const queueMatches = await loadMatchRecords({ take: QUEUE_MATCH_LIMIT });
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

  const enhancedMemberBase = memberBase
    ? {
        ...memberBase,
        relatedMatches: memberBase.relatedMatches.map((relatedMatch) => ({
          ...relatedMatch,
          warmIntroLoop: warmIntroLoopByMatch.get(relatedMatch.matchId) ?? null,
        })),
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
      }
    : null;

  const enhancedMatchBase = matchBase
    ? {
        ...matchBase,
        warmIntroLoop: warmIntroLoopByMatch.get(matchBase.match.matchId) ?? null,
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
      const relatedPlan =
        item.relatedMatchId && matchRecordById.get(item.relatedMatchId)
          ? serializePlan(matchRecordById.get(item.relatedMatchId)!)
          : null;
      const relatedPlanResponse = relatedPlan?.responseLoop ?? null;
      const relatedNextStep = relatedPlan?.nextStepLoop ?? null;
      const defaultReason =
        openCaseCount > 0
          ? `${openCaseCount} open moderation case(s) require concierge review.`
          : relatedLoop
            ? relatedLoop.summary
            : describeNextStepLoop(relatedNextStep)
              ? describeNextStepLoop(relatedNextStep)!
              : describePlanResponseLoop(relatedPlanResponse)
                ? describePlanResponseLoop(relatedPlanResponse)!
                : item.pendingPlanCount > 0
                  ? `${item.pendingPlanCount} planning thread(s) still need operator follow-through.`
                  : item.cooledConversationCount > 0
                    ? `${item.cooledConversationCount} cooled conversation(s) could use a recovery nudge.`
                    : item.activeConversationCount > 0
                      ? `${item.activeConversationCount} active conversation(s) are still waiting on the next operator step.`
                      : 'Recent member activity is available for concierge review.';

      return {
        ...item,
        queueState: deriveQueueState({
          latestAction,
          actionCount: actions.length,
          lastTouchedAt: item.relatedMatchId
            ? (() => {
                const relatedMatch = queueMatches.find((match) => match.id === item.relatedMatchId);
                return relatedMatch ? computeLastActivityAt(relatedMatch) : null;
              })()
            : null,
          hasSafetySignal: openCaseCount > 0,
          hasOpenWork:
            isActiveNextStepLoop(relatedNextStep) ||
            item.activeConversationCount > 0 ||
            item.pendingPlanCount > 0 ||
            item.cooledConversationCount > 0,
          defaultReason,
          safetyReason: `${openCaseCount} open moderation case(s) place this member in review.`,
          override: warmIntroQueueOverride(relatedLoop),
        }),
        warmIntroLoop: relatedLoop,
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
      const dateDayReason = describeDateDayLoop(plan?.dayOfLoop ?? null);
      const planResponseReason = describePlanResponseLoop(plan?.responseLoop ?? null);
      const nextStepReason = describeNextStepLoop(plan?.nextStepLoop ?? null);
      const alignmentReason = describeOutcomeAlignmentLoop(plan?.alignmentLoop ?? null);
      const outcomeReason = describeOutcomeResolutionLoop(plan?.outcomeLoop ?? null);
      const needsReflection =
        Boolean(plan?.isPast) && (plan?.feedbacks.length ?? 0) < Math.max(participantIds.length, 1);
      const defaultReason =
        openCaseCount > 0
          ? `${openCaseCount} open moderation case(s) touch this match and need review.`
          : warmIntroLoop
            ? warmIntroLoop.summary
            : nextStepReason
              ? nextStepReason
              : alignmentReason
                ? alignmentReason
                : outcomeReason
                  ? outcomeReason
                  : dateDayReason
                    ? dateDayReason
                    : planResponseReason
                      ? planResponseReason
                      : plan && !plan.isPast && plan.dayOfLoop?.status !== 'all_set_for_plan'
                        ? 'An upcoming confirmed plan still needs operator follow-through.'
                        : needsReflection
                          ? 'A past plan is still missing private follow-through from at least one member.'
                          : item.status === 'chat_open' && item.messageCount > 0
                            ? 'The conversation is active enough for concierge planning support.'
                            : 'This match is stable and no active concierge issue is open.';

      return {
        ...item,
        queueState: deriveQueueState({
          latestAction,
          actionCount: actions.length,
          lastTouchedAt: matchRecord
            ? computeLastActivityAt(matchRecord)
            : item.lastActivityAt
              ? new Date(item.lastActivityAt)
              : null,
          hasSafetySignal: openCaseCount > 0,
          hasOpenWork:
            isActiveNextStepLoop(plan?.nextStepLoop ?? null) ||
            isActiveOutcomeAlignmentLoop(plan?.alignmentLoop ?? null) ||
            isActiveOutcomeResolutionLoop(plan?.outcomeLoop ?? null) ||
            isActiveDateDayLoop(plan?.dayOfLoop ?? null) ||
            isActivePlanResponseLoop(plan?.responseLoop ?? null) ||
            Boolean(plan && !plan.isPast && plan.dayOfLoop?.status !== 'all_set_for_plan') ||
            needsReflection ||
            (item.status === 'chat_open' && item.messageCount > 0),
          defaultReason,
          safetyReason: `${openCaseCount} open moderation case(s) place this match in safety review.`,
          override: warmIntroQueueOverride(warmIntroLoop),
        }),
        warmIntroLoop,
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

  const member = enhancedMemberBase
    ? {
        ...enhancedMemberBase,
        queueState: deriveQueueState({
          latestAction: (groupedActions.members.get(enhancedMemberBase.member.id) ?? [])[0] ?? null,
          actionCount: groupedActions.members.get(enhancedMemberBase.member.id)?.length ?? 0,
          lastTouchedAt: enhancedMemberBase.relatedMatches[0]?.lastActivityAt
            ? new Date(enhancedMemberBase.relatedMatches[0].lastActivityAt)
            : null,
          hasSafetySignal: enhancedMemberBase.counts.openModerationCases > 0,
          hasOpenWork:
            enhancedMemberBase.relatedMatches.some((relatedMatch) =>
              isActiveNextStepLoop(relatedMatch.plan?.nextStepLoop ?? null),
            ) ||
            enhancedMemberBase.counts.activeConversationCount > 0 ||
            enhancedMemberBase.counts.pendingPlanCount > 0 ||
            enhancedMemberBase.counts.pendingReflectionCount > 0 ||
            enhancedMemberBase.counts.cooledConversationCount > 0,
          defaultReason:
            enhancedMemberBase.warmIntroLoops[0]?.summary ??
            enhancedMemberBase.relatedMatches
              .map((relatedMatch) => describeNextStepLoop(relatedMatch.plan?.nextStepLoop ?? null))
              .find((value): value is string => Boolean(value)) ??
            enhancedMemberBase.relatedMatches
              .map((relatedMatch) =>
                describeOutcomeAlignmentLoop(relatedMatch.plan?.alignmentLoop ?? null),
              )
              .find((value): value is string => Boolean(value)) ??
            enhancedMemberBase.relatedMatches
              .map((relatedMatch) =>
                describeOutcomeResolutionLoop(relatedMatch.plan?.outcomeLoop ?? null),
              )
              .find((value): value is string => Boolean(value)) ??
            enhancedMemberBase.relatedMatches
              .map((relatedMatch) =>
                describePlanResponseLoop(relatedMatch.plan?.responseLoop ?? null),
              )
              .find((value): value is string => Boolean(value)) ??
            (enhancedMemberBase.counts.pendingPlanCount > 0
              ? `${enhancedMemberBase.counts.pendingPlanCount} plan thread(s) still need operator follow-through.`
              : enhancedMemberBase.counts.pendingReflectionCount > 0
                ? `${enhancedMemberBase.counts.pendingReflectionCount} past plan(s) still need private follow-through.`
                : enhancedMemberBase.counts.cooledConversationCount > 0
                  ? `${enhancedMemberBase.counts.cooledConversationCount} cooled conversation(s) could use recovery outreach.`
                  : enhancedMemberBase.counts.activeConversationCount > 0
                    ? `${enhancedMemberBase.counts.activeConversationCount} active conversation(s) still need the next concierge step.`
                    : 'No active concierge issue is open for this member.'),
          safetyReason: `${enhancedMemberBase.counts.openModerationCases} open moderation case(s) place this member in review.`,
          override: enhancedMemberBase.relatedMatches[0]?.warmIntroLoop
            ? warmIntroQueueOverride(enhancedMemberBase.relatedMatches[0].warmIntroLoop)
            : null,
        }),
      }
    : null;

  const match = enhancedMatchBase
    ? {
        ...enhancedMatchBase,
        queueState: deriveQueueState({
          latestAction:
            (groupedActions.matches.get(enhancedMatchBase.match.matchId) ?? [])[0] ?? null,
          actionCount: groupedActions.matches.get(enhancedMatchBase.match.matchId)?.length ?? 0,
          lastTouchedAt: enhancedMatchBase.match.lastActivityAt
            ? new Date(enhancedMatchBase.match.lastActivityAt)
            : null,
          hasSafetySignal:
            enhancedMatchBase.safety.openModerationCases > 0 ||
            enhancedMatchBase.safety.pairReportCount > 0,
          hasOpenWork:
            isActiveNextStepLoop(enhancedMatchBase.plan?.nextStepLoop ?? null) ||
            isActiveOutcomeAlignmentLoop(enhancedMatchBase.plan?.alignmentLoop ?? null) ||
            isActiveOutcomeResolutionLoop(enhancedMatchBase.plan?.outcomeLoop ?? null) ||
            isActivePlanResponseLoop(enhancedMatchBase.plan?.responseLoop ?? null) ||
            Boolean(enhancedMatchBase.plan && !enhancedMatchBase.plan.isPast) ||
            (Boolean(enhancedMatchBase.plan?.isPast) &&
              (enhancedMatchBase.plan?.feedbacks.length ?? 0) <
                Math.max(enhancedMatchBase.members.length, 1)) ||
            (enhancedMatchBase.match.status === 'chat_open' &&
              enhancedMatchBase.conversation.messageCount > 0),
          defaultReason:
            enhancedMatchBase.warmIntroLoop?.summary ??
            describeNextStepLoop(enhancedMatchBase.plan?.nextStepLoop ?? null) ??
            describeOutcomeAlignmentLoop(enhancedMatchBase.plan?.alignmentLoop ?? null) ??
            describeOutcomeResolutionLoop(enhancedMatchBase.plan?.outcomeLoop ?? null) ??
            describePlanResponseLoop(enhancedMatchBase.plan?.responseLoop ?? null) ??
            (enhancedMatchBase.plan && !enhancedMatchBase.plan.isPast
              ? 'This upcoming plan still needs concierge follow-through.'
              : enhancedMatchBase.plan?.isPast &&
                  (enhancedMatchBase.plan.feedbacks.length ?? 0) <
                    Math.max(enhancedMatchBase.members.length, 1)
                ? 'This past plan is still missing private follow-through from at least one member.'
                : enhancedMatchBase.match.status === 'chat_open' &&
                    enhancedMatchBase.conversation.messageCount > 0
                  ? 'The conversation is active enough for concierge planning support.'
                  : 'No active concierge issue is open for this match.'),
          safetyReason:
            enhancedMatchBase.safety.openModerationCases > 0
              ? `${enhancedMatchBase.safety.openModerationCases} open moderation case(s) place this match in review.`
              : `${enhancedMatchBase.safety.pairReportCount} pair report(s) place this match in review.`,
          override: warmIntroQueueOverride(enhancedMatchBase.warmIntroLoop),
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

  const queue = {
    bucketCounts: buildBucketCounts(queueMembers, queueMatchesWithState),
    members: queueMembers,
    matches: queueMatchesWithState,
  };

  return {
    generatedAt: new Date().toISOString(),
    viewerAdminId: params.viewerAdminId ?? null,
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
