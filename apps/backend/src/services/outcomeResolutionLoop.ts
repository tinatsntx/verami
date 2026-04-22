const OUTCOME_RESOLUTION_INTENTS = [
  "happened_and_interested",
  "happened_not_sure",
  "happened_not_continuing",
  "did_not_happen_need_recovery",
  "did_not_happen_not_continuing",
  "need_concierge_help",
  "felt_unsafe",
] as const;

const CLOSED_MATCH_STATUSES = new Set(["CLOSED", "EXPIRED", "ARCHIVED", "DECLINED"]);
const CANCELED_PLAN_STATUSES = new Set(["CANCELED", "CANCELLED"]);

export type OutcomeResolutionIntent = (typeof OUTCOME_RESOLUTION_INTENTS)[number];

export type OutcomeResolutionState =
  | "no_outcome_resolution_needed"
  | "awaiting_my_outcome_resolution"
  | "outcome_resolution_ready"
  | "plan_happened"
  | "plan_did_not_happen"
  | "needs_recovery"
  | "interested_in_second_date"
  | "not_sure_yet"
  | "graceful_close"
  | "safety_follow_up"
  | "conversation_closed";

export type OutcomeResolutionRecord = {
  userId: string;
  viewedAt: Date | string | null;
  intent: OutcomeResolutionIntent | null;
  respondedAt: Date | string | null;
};

export type SerializedOutcomeResolutionState = {
  status: OutcomeResolutionState;
  viewedAt: string | null;
  intent: OutcomeResolutionIntent | null;
  respondedAt: string | null;
  needsResponse: boolean;
  needsRecovery: boolean;
  needsSafetyFollowUp: boolean;
};

export type SerializedOutcomeResolutionMemberState = SerializedOutcomeResolutionState & {
  memberId: string;
  memberName: string;
};

export type OutcomeResolutionLoopSummary = {
  status: OutcomeResolutionState;
  memberStates: SerializedOutcomeResolutionMemberState[];
  waitingOnMemberIds: string[];
  pendingViewMemberIds: string[];
  readyToRespondMemberIds: string[];
  happenedMemberIds: string[];
  didNotHappenMemberIds: string[];
  interestedMemberIds: string[];
  notSureMemberIds: string[];
  gracefulCloseMemberIds: string[];
  helpRequestedMemberIds: string[];
  unsafeMemberIds: string[];
  latestOutcomeAt: string | null;
  allResponded: boolean;
  needsRecovery: boolean;
  needsSafetyFollowUp: boolean;
};

type DeriveOutcomeResolutionStateParams = {
  matchStatus: string | null;
  hasPlan: boolean;
  planStatus: string | null;
  planStartsAt: Date | string | null;
  planUpdatedAt: Date | string | null;
  viewedAt: Date | string | null;
  intent: OutcomeResolutionIntent | null;
  respondedAt: Date | string | null;
};

type SerializeOutcomeResolutionStateParams = Omit<
  DeriveOutcomeResolutionStateParams,
  "viewedAt" | "intent" | "respondedAt"
> & {
  outcome: OutcomeResolutionRecord | null;
};

type BuildOutcomeResolutionLoopSummaryParams = {
  matchStatus: string | null;
  hasPlan: boolean;
  planStatus: string | null;
  planStartsAt: Date | string | null;
  planUpdatedAt: Date | string | null;
  participantIds: string[];
  memberNames: Record<string, string>;
  outcomes: OutcomeResolutionRecord[];
};

function normalizeStatus(value: string | null | undefined): string {
  return (value ?? "").trim().toUpperCase();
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

function isHappenedIntent(intent: OutcomeResolutionIntent | null): boolean {
  return Boolean(intent?.startsWith("happened_"));
}

function isDidNotHappenIntent(intent: OutcomeResolutionIntent | null): boolean {
  return Boolean(intent?.startsWith("did_not_happen_"));
}

export function normalizeOutcomeResolutionIntent(value: unknown): OutcomeResolutionIntent | null {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  return OUTCOME_RESOLUTION_INTENTS.includes(normalized as OutcomeResolutionIntent)
    ? (normalized as OutcomeResolutionIntent)
    : null;
}

export function deriveOutcomeResolutionState(
  params: DeriveOutcomeResolutionStateParams,
): OutcomeResolutionState {
  if (!params.hasPlan || CANCELED_PLAN_STATUSES.has(normalizeStatus(params.planStatus))) {
    return "no_outcome_resolution_needed";
  }

  const currentIntent =
    params.intent && isCurrentPlanInteraction(params.respondedAt, params.planUpdatedAt)
      ? params.intent
      : null;

  if (currentIntent === "felt_unsafe") {
    return "safety_follow_up";
  }
  if (
    currentIntent === "need_concierge_help" ||
    currentIntent === "did_not_happen_need_recovery"
  ) {
    return "needs_recovery";
  }
  if (currentIntent === "happened_and_interested") {
    return "interested_in_second_date";
  }
  if (currentIntent === "happened_not_sure") {
    return "not_sure_yet";
  }
  if (currentIntent === "happened_not_continuing") {
    return "graceful_close";
  }
  if (currentIntent === "did_not_happen_not_continuing") {
    return "plan_did_not_happen";
  }

  if (CLOSED_MATCH_STATUSES.has(normalizeStatus(params.matchStatus))) {
    return "conversation_closed";
  }

  const planStartsAtTs = toTimestamp(params.planStartsAt);
  if (planStartsAtTs == null || planStartsAtTs > Date.now()) {
    return "no_outcome_resolution_needed";
  }

  const hasCurrentView = isCurrentPlanInteraction(params.viewedAt, params.planUpdatedAt);
  if (hasCurrentView) {
    return "outcome_resolution_ready";
  }

  return "awaiting_my_outcome_resolution";
}

export function serializeOutcomeResolutionState(
  params: SerializeOutcomeResolutionStateParams,
): SerializedOutcomeResolutionState | null {
  if (!params.hasPlan) {
    return null;
  }

  const viewedAt = toIso(params.outcome?.viewedAt);
  const respondedAt = toIso(params.outcome?.respondedAt);
  const intent = params.outcome?.intent ?? null;
  const status = deriveOutcomeResolutionState({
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
      status === "awaiting_my_outcome_resolution" || status === "outcome_resolution_ready",
    needsRecovery: status === "needs_recovery" || status === "plan_did_not_happen",
    needsSafetyFollowUp: status === "safety_follow_up",
  };
}

export function buildOutcomeResolutionLoopSummary(
  params: BuildOutcomeResolutionLoopSummaryParams,
): OutcomeResolutionLoopSummary | null {
  if (!params.hasPlan) {
    return null;
  }

  const outcomesByUserId = new Map(params.outcomes.map((outcome) => [outcome.userId, outcome] as const));
  const memberStates = params.participantIds.map((memberId) => {
    const serialized = serializeOutcomeResolutionState({
      matchStatus: params.matchStatus,
      hasPlan: params.hasPlan,
      planStatus: params.planStatus,
      planStartsAt: params.planStartsAt,
      planUpdatedAt: params.planUpdatedAt,
      outcome: outcomesByUserId.get(memberId) ?? null,
    });
    return {
      memberId,
      memberName: params.memberNames[memberId] ?? "Member",
      status: serialized?.status ?? "no_outcome_resolution_needed",
      viewedAt: serialized?.viewedAt ?? null,
      intent: serialized?.intent ?? null,
      respondedAt: serialized?.respondedAt ?? null,
      needsResponse: serialized?.needsResponse ?? false,
      needsRecovery: serialized?.needsRecovery ?? false,
      needsSafetyFollowUp: serialized?.needsSafetyFollowUp ?? false,
    } satisfies SerializedOutcomeResolutionMemberState;
  });

  const waitingOnMemberIds = memberStates
    .filter(
      (state) =>
        state.status === "awaiting_my_outcome_resolution" ||
        state.status === "outcome_resolution_ready",
    )
    .map((state) => state.memberId);
  const pendingViewMemberIds = memberStates
    .filter((state) => state.status === "awaiting_my_outcome_resolution")
    .map((state) => state.memberId);
  const readyToRespondMemberIds = memberStates
    .filter((state) => state.status === "outcome_resolution_ready")
    .map((state) => state.memberId);
  const happenedMemberIds = memberStates
    .filter((state) => isHappenedIntent(state.intent))
    .map((state) => state.memberId);
  const didNotHappenMemberIds = memberStates
    .filter((state) => isDidNotHappenIntent(state.intent))
    .map((state) => state.memberId);
  const interestedMemberIds = memberStates
    .filter((state) => state.intent === "happened_and_interested")
    .map((state) => state.memberId);
  const notSureMemberIds = memberStates
    .filter((state) => state.intent === "happened_not_sure")
    .map((state) => state.memberId);
  const gracefulCloseMemberIds = memberStates
    .filter(
      (state) =>
        state.intent === "happened_not_continuing" ||
        state.intent === "did_not_happen_not_continuing",
    )
    .map((state) => state.memberId);
  const helpRequestedMemberIds = memberStates
    .filter((state) => state.intent === "need_concierge_help")
    .map((state) => state.memberId);
  const unsafeMemberIds = memberStates
    .filter((state) => state.intent === "felt_unsafe")
    .map((state) => state.memberId);

  const latestOutcomeAt = memberStates.reduce<string | null>((latest, state) => {
    if (!state.respondedAt) {
      return latest;
    }
    if (!latest) {
      return state.respondedAt;
    }
    return new Date(state.respondedAt).getTime() > new Date(latest).getTime()
      ? state.respondedAt
      : latest;
  }, null);

  const allResponded =
    params.participantIds.length > 0 && memberStates.every((state) => state.respondedAt != null);
  const needsRecovery = memberStates.some((state) => state.needsRecovery);
  const needsSafetyFollowUp = memberStates.some((state) => state.needsSafetyFollowUp);

  let status: OutcomeResolutionState = "no_outcome_resolution_needed";
  if (needsSafetyFollowUp) {
    status = "safety_follow_up";
  } else if (waitingOnMemberIds.length > 0) {
    status = readyToRespondMemberIds.length > 0
      ? "outcome_resolution_ready"
      : "awaiting_my_outcome_resolution";
  } else if (needsRecovery || helpRequestedMemberIds.length > 0) {
    status = "needs_recovery";
  } else if (
    interestedMemberIds.length > 0 &&
    interestedMemberIds.length === params.participantIds.length
  ) {
    status = "interested_in_second_date";
  } else if (
    notSureMemberIds.length > 0 &&
    notSureMemberIds.length === params.participantIds.length
  ) {
    status = "not_sure_yet";
  } else if (
    gracefulCloseMemberIds.length > 0 &&
    gracefulCloseMemberIds.length === params.participantIds.length
  ) {
    status = "graceful_close";
  } else if (happenedMemberIds.length > 0) {
    status = "plan_happened";
  } else if (didNotHappenMemberIds.length > 0) {
    status = "plan_did_not_happen";
  } else if (CLOSED_MATCH_STATUSES.has(normalizeStatus(params.matchStatus))) {
    status = "conversation_closed";
  }

  return {
    status,
    memberStates,
    waitingOnMemberIds,
    pendingViewMemberIds,
    readyToRespondMemberIds,
    happenedMemberIds,
    didNotHappenMemberIds,
    interestedMemberIds,
    notSureMemberIds,
    gracefulCloseMemberIds,
    helpRequestedMemberIds,
    unsafeMemberIds,
    latestOutcomeAt,
    allResponded,
    needsRecovery,
    needsSafetyFollowUp,
  };
}
