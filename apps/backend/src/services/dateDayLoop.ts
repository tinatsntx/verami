const DATE_DAY_SIGNAL_KINDS = [
  "still_on",
  "running_late",
  "need_new_time",
  "help_me",
  "report_no_show",
] as const;

const CLOSED_MATCH_STATUSES = new Set(["CLOSED", "EXPIRED", "ARCHIVED", "DECLINED"]);
const CANCELED_PLAN_STATUSES = new Set(["CANCELED", "CANCELLED"]);
const DAY_OF_WINDOW_MS = 24 * 60 * 60 * 1000;

export type DateDaySignalKind = (typeof DATE_DAY_SIGNAL_KINDS)[number];

export type DateDayState =
  | "plan_upcoming"
  | "day_of_check_in_needed"
  | "all_set_for_plan"
  | "running_late_or_change_requested"
  | "needs_day_of_help"
  | "possible_no_show_help_available"
  | "post_plan_reflection_ready"
  | "conversation_closed";

export type DateDaySignalRecord = {
  userId: string;
  viewedAt: Date | string | null;
  kind: DateDaySignalKind | null;
  signaledAt: Date | string | null;
};

export type SerializedDateDayViewerState = {
  status: DateDayState;
  viewedAt: string | null;
  kind: DateDaySignalKind | null;
  signaledAt: string | null;
  needsCheckIn: boolean;
  needsRecovery: boolean;
};

export type SerializedDateDayMemberState = SerializedDateDayViewerState & {
  memberId: string;
  memberName: string;
  feedbackSubmitted: boolean;
};

export type DateDayLoopSummary = {
  status: DateDayState;
  memberStates: SerializedDateDayMemberState[];
  waitingOnMemberIds: string[];
  viewedMemberIds: string[];
  pendingSignalMemberIds: string[];
  stillOnMemberIds: string[];
  runningLateMemberIds: string[];
  needsNewTimeMemberIds: string[];
  helpRequestedMemberIds: string[];
  noShowReportedMemberIds: string[];
  latestSignalAt: string | null;
  allSet: boolean;
  needsRecovery: boolean;
};

type DeriveDateDayStateParams = {
  matchStatus: string | null;
  hasPlan: boolean;
  planStatus: string | null;
  planStartsAt: Date | string | null;
  planUpdatedAt: Date | string | null;
  feedbackSubmitted: boolean;
  signal: DateDaySignalRecord | null;
};

type BuildDateDayLoopSummaryParams = {
  matchStatus: string | null;
  hasPlan: boolean;
  planStatus: string | null;
  planStartsAt: Date | string | null;
  planUpdatedAt: Date | string | null;
  participantIds: string[];
  memberNames: Record<string, string>;
  feedbackByUserId?: ReadonlySet<string>;
  signals: DateDaySignalRecord[];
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

function isInsideDateDayWindow(planStartsAt: Date | string | null | undefined): boolean {
  const startsAtTs = toTimestamp(planStartsAt);
  if (startsAtTs == null) {
    return false;
  }
  const now = Date.now();
  return startsAtTs > now && startsAtTs - now <= DAY_OF_WINDOW_MS;
}

export function normalizeDateDaySignalKind(value: unknown): DateDaySignalKind | null {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  return DATE_DAY_SIGNAL_KINDS.includes(normalized as DateDaySignalKind)
    ? (normalized as DateDaySignalKind)
    : null;
}

export function deriveDateDayState(params: DeriveDateDayStateParams): DateDayState | null {
  if (!params.hasPlan || CANCELED_PLAN_STATUSES.has(normalizeStatus(params.planStatus))) {
    return null;
  }

  if (CLOSED_MATCH_STATUSES.has(normalizeStatus(params.matchStatus))) {
    return "conversation_closed";
  }

  const startsAtTs = toTimestamp(params.planStartsAt);
  const currentSignalKind =
    params.signal?.kind && isCurrentPlanInteraction(params.signal.signaledAt, params.planUpdatedAt)
      ? params.signal.kind
      : null;

  if (currentSignalKind === "report_no_show") {
    return "possible_no_show_help_available";
  }
  if (currentSignalKind === "help_me") {
    return "needs_day_of_help";
  }
  if (currentSignalKind === "running_late" || currentSignalKind === "need_new_time") {
    return "running_late_or_change_requested";
  }
  if (currentSignalKind === "still_on") {
    return startsAtTs != null && startsAtTs <= Date.now()
      ? "post_plan_reflection_ready"
      : "all_set_for_plan";
  }

  if (startsAtTs != null && startsAtTs <= Date.now()) {
    return params.feedbackSubmitted ? null : "post_plan_reflection_ready";
  }

  return isInsideDateDayWindow(params.planStartsAt) ? "day_of_check_in_needed" : "plan_upcoming";
}

export function serializeDateDayViewerState(params: DeriveDateDayStateParams): SerializedDateDayViewerState | null {
  const status = deriveDateDayState(params);
  if (!status) {
    return null;
  }

  const viewedAt = isCurrentPlanInteraction(params.signal?.viewedAt, params.planUpdatedAt)
    ? toIso(params.signal?.viewedAt)
    : null;
  const signaledAt = isCurrentPlanInteraction(params.signal?.signaledAt, params.planUpdatedAt)
    ? toIso(params.signal?.signaledAt)
    : null;
  const kind = signaledAt ? params.signal?.kind ?? null : null;

  return {
    status,
    viewedAt,
    kind,
    signaledAt,
    needsCheckIn:
      status === "day_of_check_in_needed" ||
      status === "running_late_or_change_requested" ||
      status === "needs_day_of_help" ||
      status === "possible_no_show_help_available",
    needsRecovery:
      status === "running_late_or_change_requested" ||
      status === "needs_day_of_help" ||
      status === "possible_no_show_help_available",
  };
}

export function buildDateDayLoopSummary(params: BuildDateDayLoopSummaryParams): DateDayLoopSummary | null {
  if (!params.hasPlan || CANCELED_PLAN_STATUSES.has(normalizeStatus(params.planStatus))) {
    return null;
  }

  const feedbackByUserId = params.feedbackByUserId ?? new Set<string>();
  const signalsByUserId = new Map(params.signals.map((signal) => [signal.userId, signal] as const));
  const memberStates = params.participantIds.map((memberId) => {
    const feedbackSubmitted = feedbackByUserId.has(memberId);
    const serialized =
      serializeDateDayViewerState({
        matchStatus: params.matchStatus,
        hasPlan: params.hasPlan,
        planStatus: params.planStatus,
        planStartsAt: params.planStartsAt,
        planUpdatedAt: params.planUpdatedAt,
        feedbackSubmitted,
        signal: signalsByUserId.get(memberId) ?? null,
      }) ??
      ({
        status: "post_plan_reflection_ready",
        viewedAt: null,
        kind: null,
        signaledAt: null,
        needsCheckIn: false,
        needsRecovery: false,
      } satisfies SerializedDateDayViewerState);

    return {
      memberId,
      memberName: params.memberNames[memberId] ?? "Member",
      feedbackSubmitted,
      ...serialized,
    } satisfies SerializedDateDayMemberState;
  });

  const waitingOnMemberIds = memberStates
    .filter((state) => state.status === "day_of_check_in_needed")
    .map((state) => state.memberId);
  const viewedMemberIds = memberStates
    .filter((state) => state.viewedAt != null)
    .map((state) => state.memberId);
  const pendingSignalMemberIds = memberStates
    .filter((state) => state.status === "day_of_check_in_needed" && state.viewedAt != null)
    .map((state) => state.memberId);
  const stillOnMemberIds = memberStates
    .filter((state) => state.kind === "still_on")
    .map((state) => state.memberId);
  const runningLateMemberIds = memberStates
    .filter((state) => state.kind === "running_late")
    .map((state) => state.memberId);
  const needsNewTimeMemberIds = memberStates
    .filter((state) => state.kind === "need_new_time")
    .map((state) => state.memberId);
  const helpRequestedMemberIds = memberStates
    .filter((state) => state.kind === "help_me")
    .map((state) => state.memberId);
  const noShowReportedMemberIds = memberStates
    .filter((state) => state.kind === "report_no_show")
    .map((state) => state.memberId);

  const latestSignalAt =
    memberStates
      .map((state) => state.signaledAt)
      .filter((value): value is string => Boolean(value))
      .sort()
      .slice(-1)[0] ?? null;

  const allFeedbackSubmitted =
    memberStates.length > 0 && memberStates.every((state) => state.feedbackSubmitted);
  if (allFeedbackSubmitted && noShowReportedMemberIds.length === 0 && helpRequestedMemberIds.length === 0) {
    return null;
  }

  let status: DateDayState = "plan_upcoming";
  if (memberStates.some((state) => state.status === "conversation_closed")) {
    status = "conversation_closed";
  } else if (noShowReportedMemberIds.length) {
    status = "possible_no_show_help_available";
  } else if (helpRequestedMemberIds.length) {
    status = "needs_day_of_help";
  } else if (runningLateMemberIds.length || needsNewTimeMemberIds.length) {
    status = "running_late_or_change_requested";
  } else if (memberStates.some((state) => state.status === "post_plan_reflection_ready")) {
    status = "post_plan_reflection_ready";
  } else if (
    memberStates.length > 0 &&
    memberStates.every((state) => state.kind === "still_on")
  ) {
    status = "all_set_for_plan";
  } else if (memberStates.some((state) => state.status === "day_of_check_in_needed")) {
    status = "day_of_check_in_needed";
  }

  return {
    status,
    memberStates,
    waitingOnMemberIds,
    viewedMemberIds,
    pendingSignalMemberIds,
    stillOnMemberIds,
    runningLateMemberIds,
    needsNewTimeMemberIds,
    helpRequestedMemberIds,
    noShowReportedMemberIds,
    latestSignalAt,
    allSet:
      memberStates.length > 0 &&
      memberStates.every((state) => state.kind === "still_on" || state.feedbackSubmitted),
    needsRecovery:
      runningLateMemberIds.length > 0 ||
      needsNewTimeMemberIds.length > 0 ||
      helpRequestedMemberIds.length > 0 ||
      noShowReportedMemberIds.length > 0,
  };
}
