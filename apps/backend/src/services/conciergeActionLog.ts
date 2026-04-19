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

export type WarmIntroWorkflowStatus = (typeof WARM_INTRO_WORKFLOW_STATUSES)[number];
export type GuidedNudgeWorkflowStatus = (typeof GUIDED_NUDGE_WORKFLOW_STATUSES)[number];
export type WarmIntroAudience = (typeof WARM_INTRO_AUDIENCES)[number];

export type WarmIntroMemberContent = {
  whyThisCouldWork: string[];
  conversationStarter: string;
  goodNextStep: string;
  safetyNote: string | null;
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
  memberContent: WarmIntroMemberContent | null;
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

function toReasonTagsInput(value: unknown): Prisma.InputJsonValue {
  return normalizeReasonTags(value);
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

function normalizeWarmIntroContent(value: unknown): WarmIntroMemberContent | null {
  const record = asRecord(value);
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
    whyThisCouldWork,
    conversationStarter,
    goodNextStep,
    safetyNote,
  };
}

function toMemberContentInput(value: unknown): Prisma.InputJsonValue | undefined {
  const normalized = normalizeWarmIntroContent(value);
  if (!normalized) {
    return undefined;
  }
  return {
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
  if (!content) {
    return null;
  }
  return {
    id: action.id,
    matchId: action.targetId,
    status,
    audience,
    headline: action.summary,
    whyThisCouldWork: content.whyThisCouldWork,
    conversationStarter: content.conversationStarter,
    goodNextStep: content.goodNextStep,
    safetyNote: content.safetyNote,
    internalNote: action.body ?? null,
    createdBy: action.createdBy,
    updatedBy: action.updatedBy ?? action.createdBy,
    createdAt: action.createdAt.toISOString(),
    updatedAt: action.updatedAt.toISOString(),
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
    memberContent: normalizeWarmIntroContent(action.memberContentJson),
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
      notes: audit.notes ?? null,
      createdAt: audit.createdAt.toISOString(),
    };
  });
}
