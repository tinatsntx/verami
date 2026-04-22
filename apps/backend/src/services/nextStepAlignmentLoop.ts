import {
  buildOutcomeAlignmentLoopSummary,
  type OutcomeAlignmentLoopSummary,
} from './outcomeAlignmentLoop';
import { type OutcomeResolutionRecord } from './outcomeResolutionLoop';

const NEXT_STEP_INTENTS = [
  'help_me_plan_second_date',
  'i_want_more_chat_first',
  'not_ready_yet',
  'help_me_close_kindly',
  'i_need_concierge_help',
] as const;

export type NextStepIntent = (typeof NEXT_STEP_INTENTS)[number];

export type NextStepAlignmentState =
  | 'no_next_step_needed'
  | 'second_date_possible'
  | 'ready_for_second_date_proposal'
  | 'keep_it_light_for_now'
  | 'waiting_on_more_time'
  | 'graceful_close_recommended'
  | 'concierge_follow_up_available'
  | 'safety_follow_up_active'
  | 'conversation_closed';

export type NextStepIntentRecord = {
  userId: string;
  viewedAt: Date | string | null;
  intent: NextStepIntent | null;
  respondedAt: Date | string | null;
};

export type SerializedNextStepViewerState = {
  viewedAt: string | null;
  intent: NextStepIntent | null;
  respondedAt: string | null;
  needsReview: boolean;
  canRespond: boolean;
  wantsSecondDateHelp: boolean;
  wantsMoreChatFirst: boolean;
  wantsToPause: boolean;
  wantsClosureHelp: boolean;
  wantsConciergeHelp: boolean;
} | null;

export type NextStepLoopMemberState = NonNullable<SerializedNextStepViewerState> & {
  memberId: string;
  memberName: string;
};

export type NextStepLoopSummary = {
  status: NextStepAlignmentState;
  alignmentStatus: OutcomeAlignmentLoopSummary['status'];
  memberStates: NextStepLoopMemberState[];
  viewedMemberIds: string[];
  waitingOnReviewMemberIds: string[];
  secondDateHelpMemberIds: string[];
  keepLightMemberIds: string[];
  notReadyMemberIds: string[];
  closureHelpMemberIds: string[];
  conciergeHelpMemberIds: string[];
  latestIntentAt: string | null;
  recommendsSecondDateAssist: boolean;
  recommendsClosureAssist: boolean;
  recommendsConciergeIntervention: boolean;
  recommendsPause: boolean;
} | null;

export type DashboardNextStepSummary = {
  status: NextStepAlignmentState;
  title: string;
  summary: string;
  recommendedAction: string;
  showSafetyReminder: boolean;
} | null;

type SharedParams = {
  matchStatus: string | null;
  hasPlan: boolean;
  planStatus: string | null;
  planStartsAt: Date | string | null;
  planUpdatedAt: Date | string | null;
  participantIds: string[];
  memberNames?: Record<string, string>;
  outcomes: OutcomeResolutionRecord[];
  nextSteps: NextStepIntentRecord[];
};

type DashboardParams = SharedParams & {
  viewerId: string;
};

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function toTimestamp(value: Date | string | null | undefined): number | null {
  const iso = toIso(value);
  if (!iso) {
    return null;
  }
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? null : parsed.getTime();
}

function isCurrentInteraction(
  interactionAt: Date | string | null | undefined,
  versionAt: Date | string | null | undefined,
): boolean {
  const interactionTs = toTimestamp(interactionAt);
  if (interactionTs == null) {
    return false;
  }
  const versionTs = toTimestamp(versionAt);
  if (versionTs == null) {
    return true;
  }
  return interactionTs >= versionTs;
}

function normalizeNextStepIntent(value: unknown): NextStepIntent | null {
  if (typeof value !== 'string') {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  return NEXT_STEP_INTENTS.includes(normalized as NextStepIntent)
    ? (normalized as NextStepIntent)
    : null;
}

export { normalizeNextStepIntent };

function isInteractiveState(status: NextStepAlignmentState): boolean {
  return status !== 'no_next_step_needed' && status !== 'conversation_closed';
}

function getCurrentVersionAt(
  planUpdatedAt: Date | string | null,
  alignmentLoop: OutcomeAlignmentLoopSummary | null,
): string | null {
  const planUpdatedIso = toIso(planUpdatedAt);
  const alignmentIso = alignmentLoop?.latestAlignmentAt ?? null;
  if (!planUpdatedIso) {
    return alignmentIso;
  }
  if (!alignmentIso) {
    return planUpdatedIso;
  }
  return new Date(planUpdatedIso).getTime() >= new Date(alignmentIso).getTime()
    ? planUpdatedIso
    : alignmentIso;
}

function buildMemberStates(
  params: SharedParams,
  alignmentLoop: OutcomeAlignmentLoopSummary | null,
): NextStepLoopMemberState[] {
  const versionAt = getCurrentVersionAt(params.planUpdatedAt, alignmentLoop);
  const nextStepByUserId = new Map(params.nextSteps.map((entry) => [entry.userId, entry] as const));

  return params.participantIds.map((memberId) => {
    const current = nextStepByUserId.get(memberId) ?? null;
    const viewedAt = isCurrentInteraction(current?.viewedAt, versionAt)
      ? toIso(current?.viewedAt)
      : null;
    const respondedAt = isCurrentInteraction(current?.respondedAt, versionAt)
      ? toIso(current?.respondedAt)
      : null;
    const intent = respondedAt ? normalizeNextStepIntent(current?.intent) : null;

    return {
      memberId,
      memberName: params.memberNames?.[memberId] ?? 'Member',
      viewedAt,
      intent,
      respondedAt,
      needsReview: false,
      canRespond: false,
      wantsSecondDateHelp: intent === 'help_me_plan_second_date',
      wantsMoreChatFirst: intent === 'i_want_more_chat_first',
      wantsToPause: intent === 'not_ready_yet',
      wantsClosureHelp: intent === 'help_me_close_kindly',
      wantsConciergeHelp: intent === 'i_need_concierge_help',
    };
  });
}

function deriveNextStepAlignmentStatus(
  alignmentLoop: OutcomeAlignmentLoopSummary | null,
  memberStates: NextStepLoopMemberState[],
): NextStepAlignmentState {
  if (!alignmentLoop) {
    return 'no_next_step_needed';
  }

  if (alignmentLoop.status === 'conversation_closed') {
    return 'conversation_closed';
  }
  if (alignmentLoop.status === 'safety_follow_up') {
    return 'safety_follow_up_active';
  }

  const hasSecondDateHelp = memberStates.some((state) => state.wantsSecondDateHelp);
  const hasKeepLight = memberStates.some((state) => state.wantsMoreChatFirst);
  const hasPause = memberStates.some((state) => state.wantsToPause);
  const hasClosureHelp = memberStates.some((state) => state.wantsClosureHelp);
  const hasConciergeHelp = memberStates.some((state) => state.wantsConciergeHelp);

  if (hasConciergeHelp || alignmentLoop.status === 'needs_concierge_follow_up') {
    return 'concierge_follow_up_available';
  }
  if (hasClosureHelp || alignmentLoop.status === 'graceful_close_ready') {
    return 'graceful_close_recommended';
  }
  if (hasPause || alignmentLoop.status === 'awaiting_other_outcome') {
    return 'waiting_on_more_time';
  }
  if (
    hasKeepLight ||
    alignmentLoop.status === 'mutual_not_sure' ||
    alignmentLoop.status === 'one_sided_interest'
  ) {
    return 'keep_it_light_for_now';
  }
  if (hasSecondDateHelp && alignmentLoop.status === 'mutual_second_date_ready') {
    return 'ready_for_second_date_proposal';
  }
  if (alignmentLoop.status === 'mutual_second_date_ready') {
    return 'second_date_possible';
  }

  return 'no_next_step_needed';
}

export function buildNextStepLoopSummary(params: SharedParams): NextStepLoopSummary {
  if (!params.hasPlan) {
    return null;
  }

  const alignmentLoop = buildOutcomeAlignmentLoopSummary({
    matchStatus: params.matchStatus,
    hasPlan: params.hasPlan,
    planStatus: params.planStatus,
    planStartsAt: params.planStartsAt,
    planUpdatedAt: params.planUpdatedAt,
    participantIds: params.participantIds,
    memberNames: params.memberNames,
    outcomes: params.outcomes,
  });

  if (!alignmentLoop || alignmentLoop.status === 'no_alignment_needed') {
    return null;
  }

  const status = deriveNextStepAlignmentStatus(
    alignmentLoop,
    buildMemberStates(params, alignmentLoop),
  );
  const memberStates = buildMemberStates(params, alignmentLoop).map((state) => ({
    ...state,
    needsReview: isInteractiveState(status) && !state.viewedAt,
    canRespond: isInteractiveState(status) && state.viewedAt != null,
  }));

  const viewedMemberIds = memberStates
    .filter((state) => state.viewedAt)
    .map((state) => state.memberId);
  const waitingOnReviewMemberIds = memberStates
    .filter((state) => isInteractiveState(status) && state.viewedAt == null)
    .map((state) => state.memberId);
  const secondDateHelpMemberIds = memberStates
    .filter((state) => state.wantsSecondDateHelp)
    .map((state) => state.memberId);
  const keepLightMemberIds = memberStates
    .filter((state) => state.wantsMoreChatFirst)
    .map((state) => state.memberId);
  const notReadyMemberIds = memberStates
    .filter((state) => state.wantsToPause)
    .map((state) => state.memberId);
  const closureHelpMemberIds = memberStates
    .filter((state) => state.wantsClosureHelp)
    .map((state) => state.memberId);
  const conciergeHelpMemberIds = memberStates
    .filter((state) => state.wantsConciergeHelp)
    .map((state) => state.memberId);
  const latestIntentAt =
    memberStates
      .map((state) => state.respondedAt)
      .filter((value): value is string => Boolean(value))
      .sort((left, right) => new Date(right).getTime() - new Date(left).getTime())[0] ?? null;

  return {
    status,
    alignmentStatus: alignmentLoop.status,
    memberStates,
    viewedMemberIds,
    waitingOnReviewMemberIds,
    secondDateHelpMemberIds,
    keepLightMemberIds,
    notReadyMemberIds,
    closureHelpMemberIds,
    conciergeHelpMemberIds,
    latestIntentAt,
    recommendsSecondDateAssist:
      status === 'second_date_possible' || status === 'ready_for_second_date_proposal',
    recommendsClosureAssist: status === 'graceful_close_recommended',
    recommendsConciergeIntervention:
      status === 'concierge_follow_up_available' || status === 'safety_follow_up_active',
    recommendsPause: status === 'keep_it_light_for_now' || status === 'waiting_on_more_time',
  };
}

export function serializeNextStepViewerState(
  params: DashboardParams,
): SerializedNextStepViewerState {
  const loop = buildNextStepLoopSummary(params);
  if (!loop) {
    return null;
  }

  const viewerState = loop.memberStates.find((state) => state.memberId === params.viewerId) ?? null;
  if (!viewerState) {
    return null;
  }

  return {
    viewedAt: viewerState.viewedAt,
    intent: viewerState.intent,
    respondedAt: viewerState.respondedAt,
    needsReview: viewerState.needsReview,
    canRespond: viewerState.canRespond,
    wantsSecondDateHelp: viewerState.wantsSecondDateHelp,
    wantsMoreChatFirst: viewerState.wantsMoreChatFirst,
    wantsToPause: viewerState.wantsToPause,
    wantsClosureHelp: viewerState.wantsClosureHelp,
    wantsConciergeHelp: viewerState.wantsConciergeHelp,
  };
}

function buildMemberSafeCopy(
  status: NextStepAlignmentState,
  viewerIntent: NextStepIntent | null,
): NonNullable<DashboardNextStepSummary> {
  switch (status) {
    case 'second_date_possible':
      return {
        status,
        title: 'Another date looks possible',
        summary:
          'The shared post-date picture is strong enough to support a low-pressure second-date move, but nothing is auto-agreed yet.',
        recommendedAction:
          'If you want to keep going, save that you want second-date help and then draft one simple public proposal.',
        showSafetyReminder: false,
      };
    case 'ready_for_second_date_proposal':
      return {
        status,
        title: 'You are ready to shape a second-date ask',
        summary:
          viewerIntent === 'help_me_plan_second_date'
            ? 'Your private next-step choice is on file, and the shared post-date signals support one low-pressure second-date proposal.'
            : 'The shared post-date signals support one low-pressure second-date proposal.',
        recommendedAction:
          'Keep the ask specific, public, and easy to answer. Concierge can help you word it without overcommitting.',
        showSafetyReminder: false,
      };
    case 'keep_it_light_for_now':
      return {
        status,
        title: 'Keep this light for now',
        summary:
          'The shared post-date picture is not strong enough for a more committed push. A slower, lighter follow-up is more truthful than forcing clarity.',
        recommendedAction:
          'Save that you want more chat first, or ask concierge for a gentle bridge message that keeps pressure low.',
        showSafetyReminder: false,
      };
    case 'waiting_on_more_time':
      return {
        status,
        title: 'Give it more time',
        summary:
          'This next step is still settling. That can mean the mutual post-date picture is incomplete, or that you want to pause before deciding.',
        recommendedAction:
          'Leave room, avoid over-pushing, and use concierge if you want help naming the cleanest pause.',
        showSafetyReminder: false,
      };
    case 'graceful_close_recommended':
      return {
        status,
        title: 'A respectful close is available',
        summary:
          'The shared post-date picture points toward a calm close rather than more momentum.',
        recommendedAction:
          'If you want to close this kindly, save that choice and use concierge to shape one short, respectful note.',
        showSafetyReminder: false,
      };
    case 'concierge_follow_up_available':
      return {
        status,
        title: 'Concierge follow-up is the safest next move',
        summary:
          'This is not a clean second-date or clean-close situation. Support, recovery, or phrasing help is more truthful than forcing a decision alone.',
        recommendedAction:
          'Ask concierge for help before you send another message, especially if the thread feels fragile or unclear.',
        showSafetyReminder: false,
      };
    case 'safety_follow_up_active':
      return {
        status,
        title: 'Keep the next step support-first',
        summary:
          'If anything felt off or unsafe, you do not need to keep engaging just to create closure.',
        recommendedAction:
          'Use concierge or support before any further contact, and keep block/report tools within reach if the conversation is still open.',
        showSafetyReminder: true,
      };
    case 'conversation_closed':
      return {
        status,
        title: 'This conversation is closed',
        summary: 'The next-step workflow is no longer active because this match is no longer live.',
        recommendedAction: 'No further action is needed here.',
        showSafetyReminder: false,
      };
    case 'no_next_step_needed':
    default:
      return {
        status: 'no_next_step_needed',
        title: 'No next-step decision is open yet',
        summary: 'The post-date workflow has not reached a shared next-step state yet.',
        recommendedAction: 'Save the private outcome loop first.',
        showSafetyReminder: false,
      };
  }
}

export function buildDashboardNextStepSummary(params: DashboardParams): DashboardNextStepSummary {
  const loop = buildNextStepLoopSummary(params);
  if (!loop) {
    return null;
  }
  const viewerState = loop.memberStates.find((state) => state.memberId === params.viewerId) ?? null;
  return buildMemberSafeCopy(loop.status, viewerState?.intent ?? null);
}
