import {
  normalizeOutcomeResolutionIntent,
  serializeOutcomeResolutionState,
  type OutcomeResolutionIntent,
  type OutcomeResolutionRecord,
  type OutcomeResolutionState,
} from "./outcomeResolutionLoop";

const CLOSE_INTENTS = new Set<OutcomeResolutionIntent>([
  "happened_not_continuing",
  "did_not_happen_not_continuing",
]);
const HELP_INTENTS = new Set<OutcomeResolutionIntent>([
  "did_not_happen_need_recovery",
  "need_concierge_help",
]);

export type OutcomeAlignmentState =
  | "no_alignment_needed"
  | "awaiting_other_outcome"
  | "mutual_second_date_ready"
  | "mutual_not_sure"
  | "one_sided_interest"
  | "needs_concierge_follow_up"
  | "graceful_close_ready"
  | "safety_follow_up"
  | "conversation_closed";

export type OutcomeAlignmentMemberState = {
  memberId: string;
  memberName: string;
  status: OutcomeResolutionState;
  viewedAt: string | null;
  intent: OutcomeResolutionIntent | null;
  respondedAt: string | null;
  needsResponse: boolean;
  needsRecovery: boolean;
  needsSafetyFollowUp: boolean;
};

export type OutcomeAlignmentLoopSummary = {
  status: OutcomeAlignmentState;
  memberStates: OutcomeAlignmentMemberState[];
  waitingOnMemberIds: string[];
  interestedMemberIds: string[];
  notSureMemberIds: string[];
  gracefulCloseMemberIds: string[];
  helpRequestedMemberIds: string[];
  unsafeMemberIds: string[];
  latestAlignmentAt: string | null;
  mutualSecondDateReady: boolean;
  oneSidedInterest: boolean;
  needsConciergeFollowUp: boolean;
  needsSafetyFollowUp: boolean;
};

export type DashboardOutcomeAlignmentSummary = {
  status: OutcomeAlignmentState;
  title: string;
  summary: string;
  recommendedAction: string;
  canAskConciergeHelp: boolean;
  canDraftSecondDateMessage: boolean;
  canPause: boolean;
  canClose: boolean;
  showSafetyReminder: boolean;
};

type BuildOutcomeAlignmentLoopSummaryParams = {
  matchStatus: string | null;
  hasPlan: boolean;
  planStatus: string | null;
  planStartsAt: Date | string | null;
  planUpdatedAt: Date | string | null;
  participantIds: string[];
  memberNames?: Record<string, string>;
  outcomes: OutcomeResolutionRecord[];
};

type BuildDashboardOutcomeAlignmentSummaryParams = BuildOutcomeAlignmentLoopSummaryParams & {
  viewerId: string;
};

function toTimestamp(value: string | null): number | null {
  if (!value) {
    return null;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.getTime();
}

function isCloseIntent(intent: OutcomeResolutionIntent | null): boolean {
  return Boolean(intent && CLOSE_INTENTS.has(intent));
}

function isHelpIntent(intent: OutcomeResolutionIntent | null): boolean {
  return Boolean(intent && HELP_INTENTS.has(intent));
}

function collectLatestOutcomesByUser(
  outcomes: OutcomeResolutionRecord[],
): Map<string, OutcomeResolutionRecord> {
  const latestByUser = new Map<string, OutcomeResolutionRecord>();
  for (const outcome of outcomes) {
    if (!latestByUser.has(outcome.userId)) {
      latestByUser.set(outcome.userId, {
        ...outcome,
        intent: normalizeOutcomeResolutionIntent(outcome.intent),
      });
    }
  }
  return latestByUser;
}

function buildMemberStates(
  params: BuildOutcomeAlignmentLoopSummaryParams,
): OutcomeAlignmentMemberState[] {
  const latestOutcomeByUser = collectLatestOutcomesByUser(params.outcomes);
  return params.participantIds.map((memberId) => {
    const outcome = latestOutcomeByUser.get(memberId) ?? null;
    const state = serializeOutcomeResolutionState({
      matchStatus: params.matchStatus,
      hasPlan: params.hasPlan,
      planStatus: params.planStatus,
      planStartsAt: params.planStartsAt,
      planUpdatedAt: params.planUpdatedAt,
      outcome,
    });
    return {
      memberId,
      memberName: params.memberNames?.[memberId] ?? "Member",
      status: state?.status ?? "no_outcome_resolution_needed",
      viewedAt: state?.viewedAt ?? null,
      intent: state?.intent ?? null,
      respondedAt: state?.respondedAt ?? null,
      needsResponse: state?.needsResponse ?? false,
      needsRecovery: state?.needsRecovery ?? false,
      needsSafetyFollowUp: state?.needsSafetyFollowUp ?? false,
    };
  });
}

function deriveOutcomeAlignmentStatus(
  memberStates: OutcomeAlignmentMemberState[],
): OutcomeAlignmentState {
  if (!memberStates.length || memberStates.every((state) => state.status === "no_outcome_resolution_needed")) {
    return "no_alignment_needed";
  }

  const interestedCount = memberStates.filter(
    (state) => state.intent === "happened_and_interested",
  ).length;
  const notSureCount = memberStates.filter((state) => state.intent === "happened_not_sure").length;
  const closeCount = memberStates.filter((state) => isCloseIntent(state.intent)).length;
  const helpCount = memberStates.filter((state) => isHelpIntent(state.intent)).length;
  const unsafeCount = memberStates.filter((state) => state.intent === "felt_unsafe").length;
  const waitingOnCount = memberStates.filter((state) => state.needsResponse).length;

  if (unsafeCount > 0) {
    return "safety_follow_up";
  }

  if (memberStates.every((state) => state.status === "conversation_closed")) {
    return "conversation_closed";
  }

  if (helpCount > 0) {
    return "needs_concierge_follow_up";
  }

  if (waitingOnCount > 0) {
    return "awaiting_other_outcome";
  }

  if (interestedCount === memberStates.length) {
    return "mutual_second_date_ready";
  }

  if (interestedCount > 0) {
    return "one_sided_interest";
  }

  if (closeCount > 0) {
    return "graceful_close_ready";
  }

  if (notSureCount === memberStates.length) {
    return "mutual_not_sure";
  }

  return "mutual_not_sure";
}

export function buildOutcomeAlignmentLoopSummary(
  params: BuildOutcomeAlignmentLoopSummaryParams,
): OutcomeAlignmentLoopSummary | null {
  if (!params.hasPlan) {
    return null;
  }

  const memberStates = buildMemberStates(params);
  const waitingOnMemberIds = memberStates
    .filter((state) => state.needsResponse)
    .map((state) => state.memberId);
  const interestedMemberIds = memberStates
    .filter((state) => state.intent === "happened_and_interested")
    .map((state) => state.memberId);
  const notSureMemberIds = memberStates
    .filter((state) => state.intent === "happened_not_sure")
    .map((state) => state.memberId);
  const gracefulCloseMemberIds = memberStates
    .filter((state) => isCloseIntent(state.intent))
    .map((state) => state.memberId);
  const helpRequestedMemberIds = memberStates
    .filter((state) => isHelpIntent(state.intent))
    .map((state) => state.memberId);
  const unsafeMemberIds = memberStates
    .filter((state) => state.intent === "felt_unsafe")
    .map((state) => state.memberId);

  const latestAlignmentAt = memberStates
    .map((state) => state.respondedAt)
    .map((value) => ({ value, ts: toTimestamp(value) }))
    .filter((entry): entry is { value: string; ts: number } => entry.value != null && entry.ts != null)
    .sort((left, right) => right.ts - left.ts)[0]?.value ?? null;

  const status = deriveOutcomeAlignmentStatus(memberStates);

  return {
    status,
    memberStates,
    waitingOnMemberIds,
    interestedMemberIds,
    notSureMemberIds,
    gracefulCloseMemberIds,
    helpRequestedMemberIds,
    unsafeMemberIds,
    latestAlignmentAt,
    mutualSecondDateReady:
      interestedMemberIds.length === memberStates.length && memberStates.length > 0,
    oneSidedInterest:
      interestedMemberIds.length > 0 && interestedMemberIds.length < memberStates.length,
    needsConciergeFollowUp: helpRequestedMemberIds.length > 0,
    needsSafetyFollowUp: unsafeMemberIds.length > 0,
  };
}

function buildMemberSafeAlignmentCopy(
  viewerIntent: OutcomeResolutionIntent,
  status: OutcomeAlignmentState,
): DashboardOutcomeAlignmentSummary {
  switch (status) {
    case "mutual_second_date_ready":
      return {
        status,
        title: "Both sides are open to another date",
        summary:
          "The private follow-through loop now shows clear mutual openness. Keep the next move simple, specific, and easy to answer.",
        recommendedAction:
          "Draft one low-pressure second-date message or ask concierge to help shape it.",
        canAskConciergeHelp: true,
        canDraftSecondDateMessage: true,
        canPause: false,
        canClose: true,
        showSafetyReminder: false,
      };
    case "awaiting_other_outcome":
      return {
        status,
        title: "Give this a little time",
        summary:
          "Your side is already saved, but the post-plan loop is not fully settled yet. Do not treat this like a clear green light.",
        recommendedAction:
          "Let it breathe for now, or ask concierge for a low-pressure follow-up if the thread stays unclear.",
        canAskConciergeHelp: true,
        canDraftSecondDateMessage: false,
        canPause: true,
        canClose: true,
        showSafetyReminder: false,
      };
    case "one_sided_interest":
      return {
        status,
        title:
          viewerIntent === "happened_and_interested"
            ? "There is not clear mutual momentum yet"
            : "You do not need to force the next step",
        summary:
          viewerIntent === "happened_and_interested"
            ? "You saved interest, but the post-plan signals are not aligned enough for a confident second-date push."
            : "The post-plan loop is not aligned enough for a clean second-date move, so a slower pace is more truthful than forcing clarity.",
        recommendedAction:
          "Keep it low-pressure, let it settle, or ask concierge to help word the next step without overcommitting.",
        canAskConciergeHelp: true,
        canDraftSecondDateMessage: false,
        canPause: true,
        canClose: true,
        showSafetyReminder: false,
      };
    case "mutual_not_sure":
      return {
        status,
        title: "This is still in a soft-hold zone",
        summary:
          "The post-plan loop does not show clear shared momentum yet. You do not need to push this into a faster yes-or-no.",
        recommendedAction:
          "Pause, leave room, or ask concierge for a gentle follow-up that keeps expectations light.",
        canAskConciergeHelp: true,
        canDraftSecondDateMessage: false,
        canPause: true,
        canClose: true,
        showSafetyReminder: false,
      };
    case "needs_concierge_follow_up":
      return {
        status,
        title: "This needs a gentler follow-up",
        summary:
          "The post-plan loop points toward support, recovery, or clarification instead of a fresh second-date ask.",
        recommendedAction:
          "Ask concierge for help before you send another push, especially if the thread feels unclear or fragile.",
        canAskConciergeHelp: true,
        canDraftSecondDateMessage: false,
        canPause: true,
        canClose: true,
        showSafetyReminder: false,
      };
    case "graceful_close_ready":
      return {
        status,
        title: "A calm close is available",
        summary:
          "This does not look ready to move forward. If you want to close it cleanly, keep it brief, respectful, and not open-ended.",
        recommendedAction:
          "Use a short close, leave it paused, or ask concierge for help wording a respectful exit.",
        canAskConciergeHelp: true,
        canDraftSecondDateMessage: false,
        canPause: true,
        canClose: true,
        showSafetyReminder: false,
      };
    case "safety_follow_up":
      return {
        status,
        title: "Keep the next step support-first",
        summary:
          "If anything felt off or unsafe, you do not need to keep engaging. Concierge can help you think through next steps without reviving the match.",
        recommendedAction:
          "Pause the thread and use concierge or support if you want help deciding what happens next.",
        canAskConciergeHelp: true,
        canDraftSecondDateMessage: false,
        canPause: true,
        canClose: true,
        showSafetyReminder: true,
      };
    case "conversation_closed":
      return {
        status,
        title: "This conversation is closed",
        summary:
          "The mutual follow-through loop is no longer active because this match is no longer live.",
        recommendedAction: "No further action is needed here.",
        canAskConciergeHelp: false,
        canDraftSecondDateMessage: false,
        canPause: false,
        canClose: false,
        showSafetyReminder: false,
      };
    case "no_alignment_needed":
    default:
      return {
        status: "no_alignment_needed",
        title: "No mutual alignment signal yet",
        summary:
          "The post-plan loop has not reached a shared next-step state yet.",
        recommendedAction: "Save your private outcome first.",
        canAskConciergeHelp: false,
        canDraftSecondDateMessage: false,
        canPause: false,
        canClose: false,
        showSafetyReminder: false,
      };
  }
}

export function buildDashboardOutcomeAlignmentSummary(
  params: BuildDashboardOutcomeAlignmentSummaryParams,
): DashboardOutcomeAlignmentSummary | null {
  const loop = buildOutcomeAlignmentLoopSummary(params);
  if (!loop) {
    return null;
  }

  const viewerState = loop.memberStates.find((state) => state.memberId === params.viewerId) ?? null;
  if (!viewerState?.intent) {
    return null;
  }

  let publicStatus = loop.status;
  if (viewerState.intent === "felt_unsafe") {
    publicStatus = "safety_follow_up";
  } else if (isHelpIntent(viewerState.intent)) {
    publicStatus = "needs_concierge_follow_up";
  } else if (isCloseIntent(viewerState.intent) && publicStatus !== "conversation_closed") {
    publicStatus = "graceful_close_ready";
  } else if (publicStatus === "safety_follow_up") {
    publicStatus =
      viewerState.intent === "happened_and_interested"
        ? "one_sided_interest"
        : viewerState.intent === "happened_not_sure"
          ? "mutual_not_sure"
          : "needs_concierge_follow_up";
  }

  return buildMemberSafeAlignmentCopy(viewerState.intent, publicStatus);
}
