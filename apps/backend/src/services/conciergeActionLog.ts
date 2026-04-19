import type { AdminAudit, ConciergeAction, ConciergeActionStatus, ConciergeActionTargetType, Prisma } from "../prismaClient";

const ACTIVE_STATUSES: ConciergeActionStatus[] = ["needs_action", "waiting_on_member", "safety_review"];

export type ConciergeActionRecord = {
  id: string;
  targetType: ConciergeActionTargetType;
  targetId: string;
  actionType: string;
  status: ConciergeActionStatus;
  summary: string;
  body: string | null;
  reasonTags: string[];
  draftText: string | null;
  createdBy: string;
  assignedTo: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  closedAt: string | null;
};

export type ConciergeActionSummary = Pick<
  ConciergeActionRecord,
  "id" | "targetType" | "targetId" | "actionType" | "status" | "summary" | "reasonTags" | "assignedTo" | "updatedAt"
>;

export type ConciergeActionTimelineEvent = {
  id: string;
  actionId: string;
  actor: string;
  eventType: string;
  targetType: ConciergeActionTargetType | null;
  targetId: string | null;
  status: ConciergeActionStatus | null;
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
  draftText?: string | null;
  createdBy: string;
  assignedTo?: string | null;
};

type ConciergeActionPatchInput = {
  actionType?: string;
  status?: ConciergeActionStatus;
  summary?: string;
  body?: string | null;
  reasonTags?: string[];
  draftText?: string | null;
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

export function serializeConciergeAction(action: ConciergeAction): ConciergeActionRecord {
  return {
    id: action.id,
    targetType: action.targetType,
    targetId: action.targetId,
    actionType: action.actionType,
    status: action.status,
    summary: action.summary,
    body: action.body ?? null,
    reasonTags: normalizeReasonTags(action.reasonTagsJson),
    draftText: action.draftText ?? null,
    createdBy: action.createdBy,
    assignedTo: action.assignedTo ?? null,
    createdAt: action.createdAt.toISOString(),
    updatedAt: action.updatedAt.toISOString(),
    resolvedAt: action.resolvedAt?.toISOString() ?? null,
    closedAt: action.closedAt?.toISOString() ?? null,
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
    summary: record.summary,
    reasonTags: record.reasonTags,
    assignedTo: record.assignedTo,
    updatedAt: record.updatedAt,
  };
}

export function pickActiveConciergeAction(actions: ConciergeAction[]): ConciergeAction | null {
  return actions.find((action) => ACTIVE_STATUSES.includes(action.status)) ?? null;
}

export function buildConciergeActionCreateData(input: ConciergeActionWriteInput) {
  const timestamps = normalizeStatusTimestamps(input.status);
  return {
    targetType: input.targetType,
    targetId: input.targetId,
    actionType: input.actionType,
    status: input.status,
    summary: input.summary,
    body: input.body ?? null,
    reasonTagsJson: toReasonTagsInput(input.reasonTags),
    draftText: input.draftText ?? null,
    createdBy: input.createdBy,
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
    summary: patch.summary ?? current.summary,
    body: patch.body === undefined ? current.body : patch.body,
    reasonTagsJson: patch.reasonTags === undefined ? toReasonTagsInput(current.reasonTagsJson) : toReasonTagsInput(patch.reasonTags),
    draftText: patch.draftText === undefined ? current.draftText : patch.draftText,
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
      summary: asString(payload.summary),
      notes: audit.notes ?? null,
      createdAt: audit.createdAt.toISOString(),
    };
  });
}
