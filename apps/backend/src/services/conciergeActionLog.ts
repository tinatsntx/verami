import type { AdminAudit, ConciergeAction, ConciergeActionStatus, ConciergeActionTargetType, Prisma } from "../prismaClient";

const ACTIVE_STATUSES: ConciergeActionStatus[] = ["needs_action", "waiting_on_member", "safety_review"];

export const WARM_INTRO_ACTION_TYPE = "warm_intro_packet";
export const GUIDED_NUDGE_ACTION_TYPE = "guided_nudge";

const WARM_INTRO_WORKFLOW_STATUSES = ["draft", "ready", "superseded", "archived"] as const;
const GUIDED_NUDGE_WORKFLOW_STATUSES = [
  "drafted",
  "copied",
  "sent_via_existing_channel",
  "dismissed",
] as const;
const WARM_INTRO_AUDIENCES = ["member_a", "member_b", "both"] as const;
const OPERATOR_DRAFT_OVERRIDE_REASONS = [
  "member_signal_changed",
  "safety_context",
  "too_early",
  "too_pushy",
  "needed_softer_tone",
  "needed_more_direct_tone",
  "other",
] as const;
const OPERATOR_DRAFT_POSTURES = [
  "direct_reversible",
  "clarify_or_hold",
  "fresh_intent_check",
  "support_first",
  "soft_scaffold",
] as const;
const WARM_INTRO_MEMBER_LIFECYCLE_STATUSES = [
  "intro_pending_view",
  "intro_response_needed",
  "intro_interested",
  "intro_need_help",
  "intro_not_now",
  "intro_pass",
  "intro_archived",
] as const;
const WARM_INTRO_RESPONSE_INTENTS = ["interested", "need_help", "not_now", "pass"] as const;

export type WarmIntroWorkflowStatus = (typeof WARM_INTRO_WORKFLOW_STATUSES)[number];
export type GuidedNudgeWorkflowStatus = (typeof GUIDED_NUDGE_WORKFLOW_STATUSES)[number];
export type WarmIntroAudience = (typeof WARM_INTRO_AUDIENCES)[number];
export type OperatorDraftOverrideReason = (typeof OPERATOR_DRAFT_OVERRIDE_REASONS)[number];
export type OperatorDraftPosture = (typeof OPERATOR_DRAFT_POSTURES)[number];
export type WarmIntroMemberLifecycleStatus =
  (typeof WARM_INTRO_MEMBER_LIFECYCLE_STATUSES)[number];
export type WarmIntroResponseIntent = (typeof WARM_INTRO_RESPONSE_INTENTS)[number];
export type WarmIntroMemberSide = Exclude<WarmIntroAudience, "both">;
export type WarmIntroResolutionStatus =
  | "intro_pending_response"
  | "intro_waiting_on_other_member"
  | "intro_mutual_interest"
  | "intro_help_requested"
  | "opener_ready"
  | "opener_sent_or_chat_started"
  | "intro_passed"
  | "intro_closed";
export type WarmIntroResolutionWaitingOn = "viewer" | "other_member" | "none";
export type WarmIntroClosedReason = "archived" | "not_now" | "pass" | null;

export type WarmIntroMemberContent = {
  headline: string;
  whyThisCouldWork: string[];
  conversationStarter: string;
  goodNextStep: string;
  safetyNote: string | null;
};

export type OperatorDraftProvenanceRecord = {
  suggestedPromptFamily: string | null;
  suggestedDraftPosture: OperatorDraftPosture | null;
  chosenPromptFamily: string | null;
  followedSuggestedFamily: boolean | null;
  overrideReason: OperatorDraftOverrideReason | null;
};

export type WarmIntroMemberStateRecord = {
  memberId: string;
  memberSide: WarmIntroMemberSide;
  viewedAt: string | null;
  responseIntent: WarmIntroResponseIntent | null;
  respondedAt: string | null;
  lifecycleStatus: WarmIntroMemberLifecycleStatus;
};

export type WarmIntroPacketRecord = {
  id: string;
  matchId: string;
  status: WarmIntroWorkflowStatus;
  audience: WarmIntroAudience;
  headline: string;
  whyThisCouldWork: string[];
  conversationStarter: string;
  goodNextStep: string;
  safetyNote: string | null;
  internalNote: string | null;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
  memberStates: WarmIntroMemberStateRecord[];
};

export type WarmIntroConversationSignals = {
  matchStatus?: string | null;
  chatOpenedAt?: string | null;
  lastMessageAt?: string | null;
  messageCount?: number | null;
};

export type WarmIntroResolutionSnapshot = {
  status: WarmIntroResolutionStatus;
  mutualInterest: boolean;
  openerReady: boolean;
  openerSentOrChatStarted: boolean;
  waitingOnMemberIds: string[];
  viewedAwaitingResponseMemberIds: string[];
  interestedMemberIds: string[];
  helpRequestedMemberIds: string[];
  notNowMemberIds: string[];
  passedMemberIds: string[];
  latestResponseAt: string | null;
  conversationStartedAt: string | null;
  lastMessageAt: string | null;
  closedReason: WarmIntroClosedReason;
};

export type WarmIntroViewerResolution = {
  status: WarmIntroResolutionStatus;
  waitingOn: WarmIntroResolutionWaitingOn;
  otherMemberResponded: boolean;
  otherMemberViewedAt: string | null;
  otherMemberRespondedAt: string | null;
  mutualInterest: boolean;
  openerReady: boolean;
  openerSentOrChatStarted: boolean;
  viewerAskedForHelp: boolean;
  closedReason: WarmIntroClosedReason;
  conversationStartedAt: string | null;
  lastMessageAt: string | null;
};

export type GuidedNudgeRecord = {
  id: string;
  matchId: string;
  status: GuidedNudgeWorkflowStatus;
  summary: string;
  note: string | null;
  draftText: string | null;
  reasonTags: string[];
  createdBy: string;
  updatedBy: string;
  assignedTo: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ConciergeActionRecord = {
  id: string;
  targetType: ConciergeActionTargetType;
  targetId: string;
  actionType: string;
  status: ConciergeActionStatus;
  workflowStatus: string | null;
  audience: WarmIntroAudience | null;
  summary: string;
  body: string | null;
  reasonTags: string[];
  draftProvenance: OperatorDraftProvenanceRecord | null;
  memberContent: WarmIntroMemberContent | null;
  memberStates: WarmIntroMemberStateRecord[];
  draftText: string | null;
  createdBy: string;
  updatedBy: string | null;
  assignedTo: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  closedAt: string | null;
  warmIntro: WarmIntroPacketRecord | null;
  guidedNudge: GuidedNudgeRecord | null;
};

export type ConciergeActionSummary = Pick<
  ConciergeActionRecord,
  | "id"
  | "targetType"
  | "targetId"
  | "actionType"
  | "status"
  | "workflowStatus"
  | "summary"
  | "reasonTags"
  | "assignedTo"
  | "updatedAt"
>;

export type ConciergeActionTimelineEvent = {
  id: string;
  actionId: string;
  actor: string;
  eventType: string;
  targetType: ConciergeActionTargetType | null;
  targetId: string | null;
  status: ConciergeActionStatus | null;
  workflowStatus: string | null;
  summary: string | null;
  draftProvenance: OperatorDraftProvenanceRecord | null;
  notes: string | null;
  createdAt: string;
};

type ConciergeActionWriteInput = {
  targetType: ConciergeActionTargetType;
  targetId: string;
  actionType: string;
  status: ConciergeActionStatus;
  summary: string;
  body?: string | null;
  reasonTags?: string[];
  draftProvenance?: unknown;
  workflowStatus?: string | null;
  audience?: WarmIntroAudience | null;
  memberContent?: WarmIntroMemberContent | null;
  draftText?: string | null;
  createdBy: string;
  updatedBy?: string | null;
  assignedTo?: string | null;
};

type ConciergeActionPatchInput = {
  actionType?: string;
  status?: ConciergeActionStatus;
  summary?: string;
  body?: string | null;
  reasonTags?: string[];
  draftProvenance?: unknown;
  workflowStatus?: string | null;
  audience?: WarmIntroAudience | null;
  memberContent?: WarmIntroMemberContent | null;
  draftText?: string | null;
  updatedBy?: string | null;
  assignedTo?: string | null;
};

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, unknown>;
}

function asString(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

function normalizeReasonTags(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return Array.from(
    new Set(
      value
        .map((entry) => asString(entry))
        .filter((entry): entry is string => Boolean(entry))
        .slice(0, 8),
    ),
  );
}

function normalizePromptFamily(value: unknown): string | null {
  const normalized = asString(value);
  if (!normalized || normalized.length > 80 || !/^[a-z0-9_]+$/i.test(normalized)) {
    return null;
  }
  return normalized;
}

function normalizeOperatorDraftPosture(value: unknown): OperatorDraftPosture | null {
  const normalized = asString(value);
  if (OPERATOR_DRAFT_POSTURES.some((entry) => entry === normalized)) {
    return normalized as OperatorDraftPosture;
  }
  return null;
}

function normalizeOperatorDraftOverrideReason(value: unknown): OperatorDraftOverrideReason | null {
  const normalized = asString(value);
  if (OPERATOR_DRAFT_OVERRIDE_REASONS.some((entry) => entry === normalized)) {
    return normalized as OperatorDraftOverrideReason;
  }
  return null;
}

export function normalizeOperatorDraftProvenance(
  value: unknown,
): OperatorDraftProvenanceRecord | null {
  const record = asRecord(value);
  const suggestedPromptFamily = normalizePromptFamily(record.suggestedPromptFamily);
  const suggestedDraftPosture = normalizeOperatorDraftPosture(record.suggestedDraftPosture);
  const chosenPromptFamily = normalizePromptFamily(record.chosenPromptFamily);
  const followedSuggestedFamily =
    typeof record.followedSuggestedFamily === "boolean"
      ? record.followedSuggestedFamily
      : suggestedPromptFamily && chosenPromptFamily
        ? suggestedPromptFamily === chosenPromptFamily
        : null;
  const overrideReason =
    followedSuggestedFamily === false
      ? normalizeOperatorDraftOverrideReason(record.overrideReason) ?? "other"
      : null;

  if (!suggestedPromptFamily && !suggestedDraftPosture && !chosenPromptFamily) {
    return null;
  }

  return {
    suggestedPromptFamily,
    suggestedDraftPosture,
    chosenPromptFamily,
    followedSuggestedFamily,
    overrideReason,
  };
}

function toReasonTagsInput(value: unknown): Prisma.InputJsonValue {
  return normalizeReasonTags(value);
}

function toDraftProvenanceInput(value: unknown): Prisma.InputJsonValue | undefined {
  const normalized = normalizeOperatorDraftProvenance(value);
  if (!normalized) {
    return undefined;
  }
  return normalized;
}

function normalizeWorkflowStatus(value: unknown): string | null {
  return asString(value);
}

function normalizeWarmIntroWorkflowStatus(value: unknown): WarmIntroWorkflowStatus | null {
  const normalized = asString(value)?.toLowerCase() ?? null;
  if (
    normalized === "draft" ||
    normalized === "ready" ||
    normalized === "superseded" ||
    normalized === "archived"
  ) {
    return normalized;
  }
  return null;
}

function normalizeGuidedNudgeWorkflowStatus(value: unknown): GuidedNudgeWorkflowStatus | null {
  const normalized = asString(value)?.toLowerCase() ?? null;
  if (
    normalized === "drafted" ||
    normalized === "copied" ||
    normalized === "sent_via_existing_channel" ||
    normalized === "dismissed"
  ) {
    return normalized;
  }
  return null;
}

function normalizeWarmIntroAudience(value: unknown): WarmIntroAudience | null {
  const normalized = asString(value)?.toLowerCase() ?? null;
  if (normalized === "member_a" || normalized === "member_b" || normalized === "both") {
    return normalized;
  }
  return null;
}

function normalizeWarmIntroMemberSide(value: unknown): WarmIntroMemberSide | null {
  const normalized = asString(value)?.toLowerCase() ?? null;
  if (normalized === "member_a" || normalized === "member_b") {
    return normalized;
  }
  return null;
}

function normalizeWarmIntroResponseIntent(value: unknown): WarmIntroResponseIntent | null {
  const normalized = asString(value)?.toLowerCase() ?? null;
  if (
    normalized === "interested" ||
    normalized === "need_help" ||
    normalized === "not_now" ||
    normalized === "pass"
  ) {
    return normalized;
  }
  return null;
}

function normalizeIsoTimestamp(value: unknown): string | null {
  const normalized = asString(value);
  if (!normalized) {
    return null;
  }
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
}

function normalizeWarmIntroContent(value: unknown): WarmIntroMemberContent | null {
  const record = asRecord(value);
  const headline = asString(record.headline);
  const whyThisCouldWork = Array.from(
    new Set(
      (Array.isArray(record.whyThisCouldWork) ? record.whyThisCouldWork : [])
        .map((entry) => asString(entry))
        .filter((entry): entry is string => Boolean(entry))
        .slice(0, 3),
    ),
  );
  const conversationStarter = asString(record.conversationStarter);
  const goodNextStep = asString(record.goodNextStep);
  const safetyNote = asString(record.safetyNote);
  if (!whyThisCouldWork.length || !conversationStarter || !goodNextStep) {
    return null;
  }
  return {
    headline: headline ?? "",
    whyThisCouldWork,
    conversationStarter,
    goodNextStep,
    safetyNote,
  };
}

export function deriveWarmIntroMemberLifecycleStatus(params: {
  workflowStatus: WarmIntroWorkflowStatus | null;
  viewedAt: string | null;
  responseIntent: WarmIntroResponseIntent | null;
}): WarmIntroMemberLifecycleStatus {
  if (params.workflowStatus === "superseded" || params.workflowStatus === "archived") {
    return "intro_archived";
  }
  if (params.responseIntent === "interested") {
    return "intro_interested";
  }
  if (params.responseIntent === "need_help") {
    return "intro_need_help";
  }
  if (params.responseIntent === "not_now") {
    return "intro_not_now";
  }
  if (params.responseIntent === "pass") {
    return "intro_pass";
  }
  if (params.viewedAt) {
    return "intro_response_needed";
  }
  return "intro_pending_view";
}

export function normalizeWarmIntroMemberStates(
  value: unknown,
  workflowStatus: WarmIntroWorkflowStatus | null,
): WarmIntroMemberStateRecord[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const deduped = new Map<string, WarmIntroMemberStateRecord>();
  for (const entry of value) {
    const record = asRecord(entry);
    const memberId = asString(record.memberId);
    const memberSide = normalizeWarmIntroMemberSide(record.memberSide);
    if (!memberId || !memberSide) {
      continue;
    }
    const viewedAt = normalizeIsoTimestamp(record.viewedAt);
    const responseIntent = normalizeWarmIntroResponseIntent(record.responseIntent);
    const respondedAt = normalizeIsoTimestamp(record.respondedAt);
    deduped.set(memberId, {
      memberId,
      memberSide,
      viewedAt,
      responseIntent,
      respondedAt,
      lifecycleStatus: deriveWarmIntroMemberLifecycleStatus({
        workflowStatus,
        viewedAt,
        responseIntent,
      }),
    });
  }

  return Array.from(deduped.values()).sort((left, right) =>
    left.memberSide.localeCompare(right.memberSide),
  );
}

export function getWarmIntroMemberState(
  value: unknown,
  params: {
    workflowStatus: WarmIntroWorkflowStatus | null;
    memberId: string;
    memberSide: WarmIntroMemberSide;
  },
): WarmIntroMemberStateRecord {
  const existing = normalizeWarmIntroMemberStates(value, params.workflowStatus).find(
    (state) => state.memberId === params.memberId,
  );
  if (existing) {
    return existing;
  }
  return {
    memberId: params.memberId,
    memberSide: params.memberSide,
    viewedAt: null,
    responseIntent: null,
    respondedAt: null,
    lifecycleStatus: deriveWarmIntroMemberLifecycleStatus({
      workflowStatus: params.workflowStatus,
      viewedAt: null,
      responseIntent: null,
    }),
  };
}

function hasPositiveWarmIntroResponse(state: WarmIntroMemberStateRecord): boolean {
  return state.responseIntent === "interested" || state.responseIntent === "need_help";
}

function hasWarmIntroConversationStarted(signals: WarmIntroConversationSignals | null | undefined): boolean {
  if (!signals) {
    return false;
  }
  if (typeof signals.messageCount === "number" && signals.messageCount > 0) {
    return true;
  }
  if (signals.lastMessageAt) {
    return true;
  }
  if (signals.chatOpenedAt) {
    return true;
  }
  return (signals.matchStatus ?? "").trim().toLowerCase() === "chat_open";
}

export function deriveWarmIntroResolutionSnapshot(params: {
  packet: WarmIntroPacketRecord;
  audienceMembers: Array<{
    memberId: string;
    memberSide: WarmIntroMemberSide;
  }>;
  conversation?: WarmIntroConversationSignals | null;
}): WarmIntroResolutionSnapshot {
  const states = params.audienceMembers.map((member) =>
    getWarmIntroMemberState(params.packet.memberStates, {
      workflowStatus: params.packet.status,
      memberId: member.memberId,
      memberSide: member.memberSide,
    }),
  );

  const interestedMemberIds = states.filter(hasPositiveWarmIntroResponse).map((state) => state.memberId);
  const helpRequestedMemberIds = states
    .filter((state) => state.responseIntent === "need_help")
    .map((state) => state.memberId);
  const notNowMemberIds = states
    .filter((state) => state.responseIntent === "not_now")
    .map((state) => state.memberId);
  const passedMemberIds = states.filter((state) => state.responseIntent === "pass").map((state) => state.memberId);
  const waitingOnMemberIds = states
    .filter((state) => !state.responseIntent && state.lifecycleStatus !== "intro_archived")
    .map((state) => state.memberId);
  const viewedAwaitingResponseMemberIds = states
    .filter((state) => state.lifecycleStatus === "intro_response_needed")
    .map((state) => state.memberId);
  const mutualInterest = states.length > 1 && states.every(hasPositiveWarmIntroResponse);
  const openerSentOrChatStarted = hasWarmIntroConversationStarted(params.conversation);
  const lastMessageAt = normalizeIsoTimestamp(params.conversation?.lastMessageAt);
  const conversationStartedAt = lastMessageAt ?? normalizeIsoTimestamp(params.conversation?.chatOpenedAt);
  const latestResponseAt =
    states
      .map((state) => state.respondedAt)
      .filter((value): value is string => Boolean(value))
      .sort((left, right) => new Date(right).getTime() - new Date(left).getTime())[0] ?? null;

  const closedReason: WarmIntroClosedReason =
    params.packet.status === "archived" || params.packet.status === "superseded"
      ? "archived"
      : passedMemberIds.length
        ? "pass"
        : notNowMemberIds.length
          ? "not_now"
          : null;

  const openerReady =
    mutualInterest &&
    !openerSentOrChatStarted &&
    !closedReason &&
    params.packet.status === "ready";

  const status: WarmIntroResolutionStatus =
    closedReason === "pass"
      ? "intro_passed"
      : closedReason
        ? "intro_closed"
        : helpRequestedMemberIds.length
          ? "intro_help_requested"
          : openerSentOrChatStarted
            ? "opener_sent_or_chat_started"
            : mutualInterest
              ? "intro_mutual_interest"
              : waitingOnMemberIds.length === states.length
                ? "intro_pending_response"
                : "intro_waiting_on_other_member";

  return {
    status,
    mutualInterest,
    openerReady,
    openerSentOrChatStarted,
    waitingOnMemberIds,
    viewedAwaitingResponseMemberIds,
    interestedMemberIds,
    helpRequestedMemberIds,
    notNowMemberIds,
    passedMemberIds,
    latestResponseAt,
    conversationStartedAt,
    lastMessageAt,
    closedReason,
  };
}

export function deriveWarmIntroViewerResolution(params: {
  packet: WarmIntroPacketRecord;
  audienceMembers: Array<{
    memberId: string;
    memberSide: WarmIntroMemberSide;
  }>;
  viewerMemberId: string;
  viewerMemberSide: WarmIntroMemberSide;
  conversation?: WarmIntroConversationSignals | null;
}): WarmIntroViewerResolution {
  const snapshot = deriveWarmIntroResolutionSnapshot(params);
  const viewerState = getWarmIntroMemberState(params.packet.memberStates, {
    workflowStatus: params.packet.status,
    memberId: params.viewerMemberId,
    memberSide: params.viewerMemberSide,
  });
  const otherState =
    params.audienceMembers
      .filter((member) => member.memberId !== params.viewerMemberId)
      .map((member) =>
        getWarmIntroMemberState(params.packet.memberStates, {
          workflowStatus: params.packet.status,
          memberId: member.memberId,
          memberSide: member.memberSide,
        }),
      )[0] ?? null;

  const waitingOn: WarmIntroResolutionWaitingOn =
    snapshot.waitingOnMemberIds.includes(params.viewerMemberId)
      ? "viewer"
      : snapshot.waitingOnMemberIds.length
        ? "other_member"
        : "none";

  const status: WarmIntroResolutionStatus =
    snapshot.openerSentOrChatStarted
      ? "opener_sent_or_chat_started"
      : snapshot.closedReason === "pass"
        ? "intro_passed"
        : snapshot.closedReason
          ? "intro_closed"
          : viewerState.responseIntent === "need_help"
            ? "intro_help_requested"
            : !viewerState.responseIntent
              ? "intro_pending_response"
              : snapshot.mutualInterest
                ? "opener_ready"
                : "intro_waiting_on_other_member";

  return {
    status,
    waitingOn,
    otherMemberResponded: Boolean(otherState?.responseIntent),
    otherMemberViewedAt: otherState?.viewedAt ?? null,
    otherMemberRespondedAt: otherState?.respondedAt ?? null,
    mutualInterest: snapshot.mutualInterest,
    openerReady: snapshot.openerReady,
    openerSentOrChatStarted: snapshot.openerSentOrChatStarted,
    viewerAskedForHelp: viewerState.responseIntent === "need_help",
    closedReason: snapshot.closedReason,
    conversationStartedAt: snapshot.conversationStartedAt,
    lastMessageAt: snapshot.lastMessageAt,
  };
}

export function upsertWarmIntroMemberState(
  value: unknown,
  params: {
    workflowStatus: WarmIntroWorkflowStatus | null;
    memberId: string;
    memberSide: WarmIntroMemberSide;
    viewedAt?: string | null;
    responseIntent?: WarmIntroResponseIntent | null;
    respondedAt?: string | null;
  },
): Prisma.InputJsonValue {
  const states = normalizeWarmIntroMemberStates(value, params.workflowStatus);
  const nextByMemberId = new Map(states.map((state) => [state.memberId, state] as const));
  const current = nextByMemberId.get(params.memberId) ?? {
    memberId: params.memberId,
    memberSide: params.memberSide,
    viewedAt: null,
    responseIntent: null,
    respondedAt: null,
    lifecycleStatus: "intro_pending_view" as WarmIntroMemberLifecycleStatus,
  };
  const viewedAt = params.viewedAt === undefined ? current.viewedAt : normalizeIsoTimestamp(params.viewedAt);
  const responseIntent =
    params.responseIntent === undefined
      ? current.responseIntent
      : normalizeWarmIntroResponseIntent(params.responseIntent);
  const respondedAt =
    params.respondedAt === undefined ? current.respondedAt : normalizeIsoTimestamp(params.respondedAt);

  nextByMemberId.set(params.memberId, {
    memberId: params.memberId,
    memberSide: params.memberSide,
    viewedAt,
    responseIntent,
    respondedAt,
    lifecycleStatus: deriveWarmIntroMemberLifecycleStatus({
      workflowStatus: params.workflowStatus,
      viewedAt,
      responseIntent,
    }),
  });

  return Array.from(nextByMemberId.values())
    .sort((left, right) => left.memberSide.localeCompare(right.memberSide))
    .map((state) => ({
      memberId: state.memberId,
      memberSide: state.memberSide,
      viewedAt: state.viewedAt,
      responseIntent: state.responseIntent,
      respondedAt: state.respondedAt,
    }));
}

function toMemberContentInput(value: unknown): Prisma.InputJsonValue | undefined {
  const normalized = normalizeWarmIntroContent(value);
  if (!normalized) {
    return undefined;
  }
  return {
    headline: normalized.headline,
    whyThisCouldWork: normalized.whyThisCouldWork,
    conversationStarter: normalized.conversationStarter,
    goodNextStep: normalized.goodNextStep,
    safetyNote: normalized.safetyNote,
  };
}

function normalizeStatusTimestamps(status: ConciergeActionStatus, current?: ConciergeAction | null) {
  const now = new Date();
  if (status === "resolved") {
    return {
      resolvedAt: current?.resolvedAt ?? now,
      closedAt: null,
    };
  }
  if (status === "closed") {
    return {
      resolvedAt: current?.resolvedAt ?? now,
      closedAt: current?.closedAt ?? now,
    };
  }
  return {
    resolvedAt: null,
    closedAt: null,
  };
}

function coerceAuditStatus(value: unknown): ConciergeActionStatus | null {
  if (
    value === "needs_action" ||
    value === "waiting_on_member" ||
    value === "resolved" ||
    value === "closed" ||
    value === "safety_review"
  ) {
    return value;
  }
  return null;
}

export function serializeWarmIntroPacket(action: ConciergeAction): WarmIntroPacketRecord | null {
  if (action.actionType !== WARM_INTRO_ACTION_TYPE) {
    return null;
  }
  const content = normalizeWarmIntroContent(action.memberContentJson);
  const status = normalizeWarmIntroWorkflowStatus(action.workflowStatus) ?? "draft";
  const audience = normalizeWarmIntroAudience(action.audience) ?? "both";
  const memberStates = normalizeWarmIntroMemberStates(action.memberStateJson, status);
  if (!content) {
    return null;
  }
  return {
    id: action.id,
    matchId: action.targetId,
    status,
    audience,
    headline: content.headline || action.summary,
    whyThisCouldWork: content.whyThisCouldWork,
    conversationStarter: content.conversationStarter,
    goodNextStep: content.goodNextStep,
    safetyNote: content.safetyNote,
    internalNote: action.body ?? null,
    createdBy: action.createdBy,
    updatedBy: action.updatedBy ?? action.createdBy,
    createdAt: action.createdAt.toISOString(),
    updatedAt: action.updatedAt.toISOString(),
    memberStates,
  };
}

export function serializeGuidedNudge(action: ConciergeAction): GuidedNudgeRecord | null {
  if (action.actionType !== GUIDED_NUDGE_ACTION_TYPE) {
    return null;
  }
  return {
    id: action.id,
    matchId: action.targetId,
    status: normalizeGuidedNudgeWorkflowStatus(action.workflowStatus) ?? "drafted",
    summary: action.summary,
    note: action.body ?? null,
    draftText: action.draftText ?? null,
    reasonTags: normalizeReasonTags(action.reasonTagsJson),
    createdBy: action.createdBy,
    updatedBy: action.updatedBy ?? action.createdBy,
    assignedTo: action.assignedTo ?? null,
    createdAt: action.createdAt.toISOString(),
    updatedAt: action.updatedAt.toISOString(),
  };
}

export function serializeConciergeAction(action: ConciergeAction): ConciergeActionRecord {
  const warmIntro = serializeWarmIntroPacket(action);
  const guidedNudge = serializeGuidedNudge(action);
  return {
    id: action.id,
    targetType: action.targetType,
    targetId: action.targetId,
    actionType: action.actionType,
    status: action.status,
    workflowStatus: normalizeWorkflowStatus(action.workflowStatus),
    audience: normalizeWarmIntroAudience(action.audience),
    summary: action.summary,
    body: action.body ?? null,
    reasonTags: normalizeReasonTags(action.reasonTagsJson),
    draftProvenance: normalizeOperatorDraftProvenance(action.draftProvenanceJson),
    memberContent: normalizeWarmIntroContent(action.memberContentJson),
    memberStates: normalizeWarmIntroMemberStates(
      action.memberStateJson,
      normalizeWarmIntroWorkflowStatus(action.workflowStatus),
    ),
    draftText: action.draftText ?? null,
    createdBy: action.createdBy,
    updatedBy: action.updatedBy ?? null,
    assignedTo: action.assignedTo ?? null,
    createdAt: action.createdAt.toISOString(),
    updatedAt: action.updatedAt.toISOString(),
    resolvedAt: action.resolvedAt?.toISOString() ?? null,
    closedAt: action.closedAt?.toISOString() ?? null,
    warmIntro,
    guidedNudge,
  };
}

export function serializeConciergeActionSummary(action: ConciergeAction | null | undefined): ConciergeActionSummary | null {
  if (!action) {
    return null;
  }
  const record = serializeConciergeAction(action);
  return {
    id: record.id,
    targetType: record.targetType,
    targetId: record.targetId,
    actionType: record.actionType,
    status: record.status,
    workflowStatus: record.workflowStatus,
    summary: record.summary,
    reasonTags: record.reasonTags,
    assignedTo: record.assignedTo,
    updatedAt: record.updatedAt,
  };
}

export function pickActiveConciergeAction(actions: ConciergeAction[]): ConciergeAction | null {
  return actions.find((action) => ACTIVE_STATUSES.includes(action.status)) ?? null;
}

export function pickCurrentWarmIntroAction(actions: ConciergeAction[]): ConciergeAction | null {
  return (
    actions.find((action) => {
      if (action.actionType !== WARM_INTRO_ACTION_TYPE) {
        return false;
      }
      const workflowStatus = normalizeWarmIntroWorkflowStatus(action.workflowStatus) ?? "draft";
      return workflowStatus === "draft" || workflowStatus === "ready";
    }) ?? null
  );
}

export function pickLatestReadyWarmIntroAction(actions: ConciergeAction[]): ConciergeAction | null {
  return (
    actions.find(
      (action) =>
        action.actionType === WARM_INTRO_ACTION_TYPE &&
        (normalizeWarmIntroWorkflowStatus(action.workflowStatus) ?? "draft") === "ready",
    ) ?? null
  );
}

export function pickCurrentGuidedNudgeAction(actions: ConciergeAction[]): ConciergeAction | null {
  return (
    actions.find((action) => {
      if (action.actionType !== GUIDED_NUDGE_ACTION_TYPE) {
        return false;
      }
      return (normalizeGuidedNudgeWorkflowStatus(action.workflowStatus) ?? "drafted") !== "dismissed";
    }) ?? null
  );
}

export function warmIntroMatchesAudience(audience: WarmIntroAudience, memberSide: "member_a" | "member_b"): boolean {
  return audience === "both" || audience === memberSide;
}

export function buildConciergeActionCreateData(input: ConciergeActionWriteInput) {
  const timestamps = normalizeStatusTimestamps(input.status);
  return {
    targetType: input.targetType,
    targetId: input.targetId,
    actionType: input.actionType,
    status: input.status,
    workflowStatus: input.workflowStatus ?? null,
    audience: input.audience ?? null,
    summary: input.summary,
    body: input.body ?? null,
    reasonTagsJson: toReasonTagsInput(input.reasonTags),
    draftProvenanceJson: toDraftProvenanceInput(input.draftProvenance),
    memberContentJson: toMemberContentInput(input.memberContent),
    draftText: input.draftText ?? null,
    createdBy: input.createdBy,
    updatedBy: input.updatedBy ?? input.createdBy,
    assignedTo: input.assignedTo ?? null,
    ...timestamps,
  };
}

export function buildConciergeActionUpdateData(current: ConciergeAction, patch: ConciergeActionPatchInput) {
  const nextStatus = patch.status ?? current.status;
  const timestamps = patch.status ? normalizeStatusTimestamps(nextStatus, current) : {
    resolvedAt: current.resolvedAt,
    closedAt: current.closedAt,
  };

  return {
    actionType: patch.actionType ?? current.actionType,
    status: nextStatus,
    workflowStatus:
      patch.workflowStatus === undefined ? current.workflowStatus ?? null : patch.workflowStatus,
    audience: patch.audience === undefined ? current.audience ?? null : patch.audience,
    summary: patch.summary ?? current.summary,
    body: patch.body === undefined ? current.body : patch.body,
    reasonTagsJson: patch.reasonTags === undefined ? toReasonTagsInput(current.reasonTagsJson) : toReasonTagsInput(patch.reasonTags),
    draftProvenanceJson:
      patch.draftProvenance === undefined
        ? toDraftProvenanceInput(current.draftProvenanceJson)
        : toDraftProvenanceInput(patch.draftProvenance),
    memberContentJson:
      patch.memberContent === undefined
        ? toMemberContentInput(current.memberContentJson)
        : toMemberContentInput(patch.memberContent),
    draftText: patch.draftText === undefined ? current.draftText : patch.draftText,
    updatedBy: patch.updatedBy === undefined ? current.updatedBy ?? null : patch.updatedBy,
    assignedTo: patch.assignedTo === undefined ? current.assignedTo : patch.assignedTo,
    ...timestamps,
  };
}

export function serializeConciergeActionTimeline(audits: AdminAudit[]): ConciergeActionTimelineEvent[] {
  return audits.map((audit) => {
    const after = asRecord(audit.after);
    const before = asRecord(audit.before);
    const payload = Object.keys(after).length ? after : before;

    return {
      id: audit.id,
      actionId: audit.entityId,
      actor: audit.actor,
      eventType: audit.action,
      targetType:
        payload.targetType === "member" || payload.targetType === "match"
          ? (payload.targetType as ConciergeActionTargetType)
          : null,
      targetId: asString(payload.targetId),
      status: coerceAuditStatus(payload.status),
      workflowStatus: asString(payload.workflowStatus),
      summary: asString(payload.summary),
      draftProvenance: normalizeOperatorDraftProvenance(payload.draftProvenanceJson),
      notes: audit.notes ?? null,
      createdAt: audit.createdAt.toISOString(),
    };
  });
}
