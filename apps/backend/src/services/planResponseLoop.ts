const PLAN_RESPONSE_INTENTS = [
  'confirm_interest',
  'need_different_time',
  'need_more_chat_first',
  'not_interested_in_this_plan',
  'ask_concierge_for_help',
] as const;

const CLOSED_MATCH_STATUSES = new Set(['CLOSED', 'EXPIRED', 'ARCHIVED', 'DECLINED']);
const CANCELED_PLAN_STATUSES = new Set(['CANCELED', 'CANCELLED']);

export type PlanResponseIntent = (typeof PLAN_RESPONSE_INTENTS)[number];

export type PlanResponseState =
  | 'no_plan_response_needed'
  | 'awaiting_my_plan_response'
  | 'plan_response_ready'
  | 'needs_new_time'
  | 'not_ready_to_confirm'
  | 'reconfirming_plan'
  | 'plan_confirmed'
  | 'follow_up_after_plan'
  | 'conversation_closed';

export type PlanResponseRecord = {
  userId: string;
  viewedAt: Date | string | null;
  intent: PlanResponseIntent | null;
  respondedAt: Date | string | null;
};

export type SerializedPlanResponseState = {
  status: PlanResponseState;
  viewedAt: string | null;
  intent: PlanResponseIntent | null;
  respondedAt: string | null;
  needsResponse: boolean;
  needsRecovery: boolean;
};

export type SerializedPlanResponseMemberState = SerializedPlanResponseState & {
  memberId: string;
  memberName: string;
};

export type PlanResponseLoopSummary = {
  status: PlanResponseState;
  memberStates: SerializedPlanResponseMemberState[];
  waitingOnMemberIds: string[];
  pendingViewMemberIds: string[];
  readyToRespondMemberIds: string[];
  needsNewTimeMemberIds: string[];
  notReadyMemberIds: string[];
  helpRequestedMemberIds: string[];
  confirmedMemberIds: string[];
  latestResponseAt: string | null;
  allConfirmed: boolean;
  needsRecovery: boolean;
};

type DerivePlanResponseStateParams = {
  matchStatus: string | null;
  hasPlan: boolean;
  planStatus: string | null;
  planStartsAt: Date | string | null;
  planUpdatedAt: Date | string | null;
  feedbackSubmitted: boolean;
  viewedAt: Date | string | null;
  intent: PlanResponseIntent | null;
  respondedAt: Date | string | null;
};

type SerializePlanResponseStateParams = Omit<
  DerivePlanResponseStateParams,
  'viewedAt' | 'intent' | 'respondedAt'
> & {
  response: PlanResponseRecord | null;
};

type BuildPlanResponseLoopSummaryParams = {
  matchStatus: string | null;
  hasPlan: boolean;
  planStatus: string | null;
  planStartsAt: Date | string | null;
  planUpdatedAt: Date | string | null;
  participantIds: string[];
  memberNames: Record<string, string>;
  feedbackByUserId?: ReadonlySet<string>;
  responses: PlanResponseRecord[];
};

function normalizeStatus(value: string | null | undefined): string {
  return (value ?? '').trim().toUpperCase();
}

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

function isCurrentPlanInteraction(
  interactionAt: Date | string | null | undefined,
  planUpdatedAt: Date | string | null | undefined,
): boolean {
  const interactionTs = toTimestamp(interactionAt);
  if (interactionTs == null) {
    return false;
  }
  const planUpdatedTs = toTimestamp(planUpdatedAt);
  if (planUpdatedTs == null) {
    return true;
  }
  return interactionTs >= planUpdatedTs;
}

export function normalizePlanResponseIntent(value: unknown): PlanResponseIntent | null {
  if (typeof value !== 'string') {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  return PLAN_RESPONSE_INTENTS.includes(normalized as PlanResponseIntent)
    ? (normalized as PlanResponseIntent)
    : null;
}

export function derivePlanResponseState(params: DerivePlanResponseStateParams): PlanResponseState {
  if (CLOSED_MATCH_STATUSES.has(normalizeStatus(params.matchStatus))) {
    return 'conversation_closed';
  }

  if (!params.hasPlan || CANCELED_PLAN_STATUSES.has(normalizeStatus(params.planStatus))) {
    return 'no_plan_response_needed';
  }

  const planStartsAtTs = toTimestamp(params.planStartsAt);
  if (planStartsAtTs != null && planStartsAtTs <= Date.now()) {
    return params.feedbackSubmitted ? 'no_plan_response_needed' : 'follow_up_after_plan';
  }

  const hasCurrentResponse =
    Boolean(params.intent) && isCurrentPlanInteraction(params.respondedAt, params.planUpdatedAt);
  if (hasCurrentResponse) {
    if (params.intent === 'confirm_interest') {
      return 'plan_confirmed';
    }
    if (params.intent === 'need_different_time') {
      return 'needs_new_time';
    }
    return 'not_ready_to_confirm';
  }

  const hasStaleResponse =
    Boolean(params.intent) &&
    params.respondedAt != null &&
    !isCurrentPlanInteraction(params.respondedAt, params.planUpdatedAt);
  if (hasStaleResponse) {
    return 'reconfirming_plan';
  }

  const hasCurrentView = isCurrentPlanInteraction(params.viewedAt, params.planUpdatedAt);
  if (hasCurrentView) {
    return 'plan_response_ready';
  }

  return 'awaiting_my_plan_response';
}

export function serializePlanResponseState(
  params: SerializePlanResponseStateParams,
): SerializedPlanResponseState | null {
  if (!params.hasPlan) {
    return null;
  }

  const viewedAt = toIso(params.response?.viewedAt);
  const respondedAt = toIso(params.response?.respondedAt);
  const intent = params.response?.intent ?? null;
  const status = derivePlanResponseState({
    ...params,
    viewedAt,
    intent,
    respondedAt,
  });

  return {
    status,
    viewedAt,
    intent,
    respondedAt,
    needsResponse:
      status === 'awaiting_my_plan_response' ||
      status === 'plan_response_ready' ||
      status === 'reconfirming_plan',
    needsRecovery: status === 'needs_new_time' || status === 'not_ready_to_confirm',
  };
}

export function buildPlanResponseLoopSummary(
  params: BuildPlanResponseLoopSummaryParams,
): PlanResponseLoopSummary | null {
  if (!params.hasPlan) {
    return null;
  }

  const feedbackByUserId = params.feedbackByUserId ?? new Set<string>();
  const responsesByUserId = new Map(params.responses.map((response) => [response.userId, response] as const));
  const memberStates = params.participantIds.map((memberId) => {
    const serialized = serializePlanResponseState({
      matchStatus: params.matchStatus,
      hasPlan: params.hasPlan,
      planStatus: params.planStatus,
      planStartsAt: params.planStartsAt,
      planUpdatedAt: params.planUpdatedAt,
      feedbackSubmitted: feedbackByUserId.has(memberId),
      response: responsesByUserId.get(memberId) ?? null,
    });
    return {
      memberId,
      memberName: params.memberNames[memberId] ?? 'Member',
      status: serialized?.status ?? 'no_plan_response_needed',
      viewedAt: serialized?.viewedAt ?? null,
      intent: serialized?.intent ?? null,
      respondedAt: serialized?.respondedAt ?? null,
      needsResponse: serialized?.needsResponse ?? false,
      needsRecovery: serialized?.needsRecovery ?? false,
    } satisfies SerializedPlanResponseMemberState;
  });

  const waitingOnMemberIds = memberStates
    .filter((state) =>
      state.status === 'awaiting_my_plan_response' ||
      state.status === 'plan_response_ready' ||
      state.status === 'reconfirming_plan',
    )
    .map((state) => state.memberId);
  const pendingViewMemberIds = memberStates
    .filter((state) => state.status === 'awaiting_my_plan_response')
    .map((state) => state.memberId);
  const readyToRespondMemberIds = memberStates
    .filter((state) => state.status === 'plan_response_ready')
    .map((state) => state.memberId);
  const needsNewTimeMemberIds = memberStates
    .filter((state) => state.status === 'needs_new_time')
    .map((state) => state.memberId);
  const notReadyMemberIds = memberStates
    .filter((state) => state.status === 'not_ready_to_confirm')
    .map((state) => state.memberId);
  const helpRequestedMemberIds = memberStates
    .filter((state) => state.intent === 'ask_concierge_for_help')
    .map((state) => state.memberId);
  const confirmedMemberIds = memberStates
    .filter((state) => state.status === 'plan_confirmed')
    .map((state) => state.memberId);

  const latestResponseAt = memberStates
    .map((state) => state.respondedAt)
    .filter((value): value is string => Boolean(value))
    .sort()
    .slice(-1)[0] ?? null;

  let status: PlanResponseState = 'no_plan_response_needed';
  if (memberStates.some((state) => state.status === 'conversation_closed')) {
    status = 'conversation_closed';
  } else if (memberStates.some((state) => state.status === 'follow_up_after_plan')) {
    status = 'follow_up_after_plan';
  } else if (needsNewTimeMemberIds.length) {
    status = 'needs_new_time';
  } else if (notReadyMemberIds.length) {
    status = 'not_ready_to_confirm';
  } else if (memberStates.some((state) => state.status === 'reconfirming_plan')) {
    status = 'reconfirming_plan';
  } else if (readyToRespondMemberIds.length) {
    status = 'plan_response_ready';
  } else if (pendingViewMemberIds.length) {
    status = 'awaiting_my_plan_response';
  } else if (
    memberStates.length > 0 &&
    memberStates.every((state) => state.status === 'plan_confirmed')
  ) {
    status = 'plan_confirmed';
  }

  return {
    status,
    memberStates,
    waitingOnMemberIds,
    pendingViewMemberIds,
    readyToRespondMemberIds,
    needsNewTimeMemberIds,
    notReadyMemberIds,
    helpRequestedMemberIds,
    confirmedMemberIds,
    latestResponseAt,
    allConfirmed:
      memberStates.length > 0 &&
      memberStates.every((state) => state.status === 'plan_confirmed'),
    needsRecovery: needsNewTimeMemberIds.length > 0 || notReadyMemberIds.length > 0,
  };
}
