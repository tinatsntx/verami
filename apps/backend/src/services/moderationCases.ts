import { Prisma } from "../prismaClient";

import { prisma } from "../db/prisma";

export type ModerationCaseAction =
  | "note_only"
  | "restrict_matching"
  | "suspend_user"
  | "reverify_user"
  | "clear_restrictions";

export type CreateModerationCaseFromReportInput = {
  reporterUserId: string;
  subjectUserId: string | null;
  targetType: "profile" | "message";
  targetId: string;
  reason: string;
  details?: string | null;
  metadata?: Record<string, unknown>;
};

const DEFAULT_SLA_MINUTES: Record<string, number> = {
  CRITICAL: 60,
  HIGH: 4 * 60,
  MEDIUM: 24 * 60,
  LOW: 72 * 60,
};

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}

function nowPlusMinutes(minutes: number): Date {
  return new Date(Date.now() + minutes * 60 * 1000);
}

function toJsonValue(value: unknown): Prisma.InputJsonValue | undefined {
  return value == null ? undefined : (value as Prisma.InputJsonValue);
}

function normalizeReason(value: string): string {
  return value.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_");
}

function deriveSeverity(reason: string): "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" {
  const normalized = normalizeReason(reason);
  if (
    normalized.includes("ASSAULT") ||
    normalized.includes("VIOLENCE") ||
    normalized.includes("MINOR") ||
    normalized.includes("EXPLOIT")
  ) {
    return "CRITICAL";
  }
  if (
    normalized.includes("UNSAFE") ||
    normalized.includes("HARASS") ||
    normalized.includes("THREAT") ||
    normalized.includes("IMPERSONAT")
  ) {
    return "HIGH";
  }
  if (normalized.includes("JOB_SOLICITATION") || normalized.includes("NETWORKING") || normalized.includes("SPAM")) {
    return "LOW";
  }
  return "MEDIUM";
}

function resolveSlaMinutes(severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL"): number {
  switch (severity) {
    case "CRITICAL":
      return parsePositiveInt(process.env.REPORT_SLA_CRITICAL_MINUTES, DEFAULT_SLA_MINUTES.CRITICAL);
    case "HIGH":
      return parsePositiveInt(process.env.REPORT_SLA_HIGH_MINUTES, DEFAULT_SLA_MINUTES.HIGH);
    case "LOW":
      return parsePositiveInt(process.env.REPORT_SLA_LOW_MINUTES, DEFAULT_SLA_MINUTES.LOW);
    case "MEDIUM":
    default:
      return parsePositiveInt(process.env.REPORT_SLA_WARNING_MINUTES, DEFAULT_SLA_MINUTES.MEDIUM);
  }
}

function buildSlaWindow(severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL") {
  const totalMinutes = resolveSlaMinutes(severity);
  const warnMinutes = Math.max(15, Math.round(totalMinutes / 2));
  return {
    slaWarnAt: nowPlusMinutes(warnMinutes),
    slaDueAt: nowPlusMinutes(totalMinutes),
  };
}

async function writeCaseEvent(input: {
  tx: Prisma.TransactionClient;
  caseId: string;
  type: "CREATED" | "ASSIGNED" | "UNASSIGNED" | "SEVERITY_CHANGED" | "NOTE_ADDED" | "ACTION_APPLIED" | "RESOLVED" | "REOPENED";
  actorId?: string | null;
  note?: string | null;
  before?: unknown;
  after?: unknown;
  metadata?: unknown;
}) {
  await input.tx.moderationCaseEvent.create({
    data: {
      caseId: input.caseId,
      type: input.type,
      actorId: input.actorId ?? null,
      note: input.note ?? null,
      before: toJsonValue(input.before),
      after: toJsonValue(input.after),
      metadata: toJsonValue(input.metadata),
    },
  });
}

async function writeAdminAudit(input: {
  tx: Prisma.TransactionClient;
  actor: string;
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  notes?: string | null;
}) {
  await input.tx.adminAudit.create({
    data: {
      actor: input.actor,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      before: toJsonValue(input.before),
      after: toJsonValue(input.after),
      notes: input.notes ?? undefined,
    },
  });
}

function serializeCaseSummary(caseRecord: {
  id: string;
  source: string;
  severity: string;
  status: string;
  assigneeAdminId: string | null;
  reportId: string | null;
  resolutionSummary: string | null;
  createdAt: Date;
  updatedAt: Date;
  firstQueuedAt: Date;
  firstAssignedAt: Date | null;
  slaWarnAt: Date | null;
  slaDueAt: Date | null;
  resolvedAt: Date | null;
  reopenedAt: Date | null;
  metadata: Prisma.JsonValue | null;
  evidenceJson: Prisma.JsonValue | null;
  subjectUser: { id: string; email: string } | null;
  reporterUser: { id: string; email: string } | null;
  report: { id: string; reason: string | null; metadata: Prisma.JsonValue | null; createdAt: Date } | null;
  _count?: { events: number };
}) {
  return {
    id: caseRecord.id,
    source: caseRecord.source,
    severity: caseRecord.severity,
    status: caseRecord.status,
    assigneeAdminId: caseRecord.assigneeAdminId,
    reportId: caseRecord.reportId,
    resolutionSummary: caseRecord.resolutionSummary,
    createdAt: caseRecord.createdAt.toISOString(),
    updatedAt: caseRecord.updatedAt.toISOString(),
    firstQueuedAt: caseRecord.firstQueuedAt.toISOString(),
    firstAssignedAt: caseRecord.firstAssignedAt?.toISOString() ?? null,
    slaWarnAt: caseRecord.slaWarnAt?.toISOString() ?? null,
    slaDueAt: caseRecord.slaDueAt?.toISOString() ?? null,
    resolvedAt: caseRecord.resolvedAt?.toISOString() ?? null,
    reopenedAt: caseRecord.reopenedAt?.toISOString() ?? null,
    metadata: caseRecord.metadata ?? null,
    evidence: caseRecord.evidenceJson ?? null,
    eventCount: caseRecord._count?.events ?? undefined,
    subjectUser: caseRecord.subjectUser
      ? {
          id: caseRecord.subjectUser.id,
          email: caseRecord.subjectUser.email,
        }
      : null,
    reporterUser: caseRecord.reporterUser
      ? {
          id: caseRecord.reporterUser.id,
          email: caseRecord.reporterUser.email,
        }
      : null,
    report: caseRecord.report
      ? {
          id: caseRecord.report.id,
          reason: caseRecord.report.reason,
          metadata: caseRecord.report.metadata ?? null,
          createdAt: caseRecord.report.createdAt.toISOString(),
        }
      : null,
  };
}

async function loadCaseOrThrow(caseId: string) {
  const found = await prisma.moderationCase.findUnique({
    where: { id: caseId },
    include: {
      subjectUser: {
        select: {
          id: true,
          email: true,
          moderationState: true,
          moderationReason: true,
          moderationUpdatedAt: true,
          selfieStatus: true,
          faceCheckStatus: true,
          launchMode: true,
        },
      },
      reporterUser: { select: { id: true, email: true } },
      report: {
        select: {
          id: true,
          reason: true,
          metadata: true,
          createdAt: true,
        },
      },
      events: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          type: true,
          actorId: true,
          note: true,
          before: true,
          after: true,
          metadata: true,
          createdAt: true,
        },
      },
    },
  });
  if (!found) {
    throw new Error("moderation_case_not_found");
  }
  return found;
}

function applyUserActionData(action: ModerationCaseAction, reason: string): Prisma.UserUpdateInput {
  const now = new Date();
  switch (action) {
    case "restrict_matching":
      return {
        moderationState: "RESTRICTED",
        moderationUpdatedAt: now,
        moderationReason: reason,
      };
    case "suspend_user":
      return {
        moderationState: "SUSPENDED",
        moderationUpdatedAt: now,
        moderationReason: reason,
      };
    case "reverify_user":
      return {
        moderationState: "REVERIFY_REQUIRED",
        moderationUpdatedAt: now,
        moderationReason: reason,
        selfieStatus: "pending",
        selfieReviewReason: "reverify_required",
        selfieLastCheckedAt: now,
        faceCheckStatus: "needs_retry",
        faceCheckPassedAt: null,
      };
    case "clear_restrictions":
      return {
        moderationState: "CLEAR",
        moderationUpdatedAt: now,
        moderationReason: null,
      };
    case "note_only":
    default:
      return {};
  }
}

export async function createModerationCaseFromReport(input: CreateModerationCaseFromReportInput): Promise<{
  reportId: string;
  caseId: string;
  severity: string;
}> {
  const severity = deriveSeverity(input.reason);
  const slaWindow = buildSlaWindow(severity);

  return prisma.$transaction(async (tx) => {
    const report = await tx.report.create({
      data: {
        reporter: input.reporterUserId,
        reported: input.subjectUserId,
        reason: input.reason.trim(),
        metadata: {
          targetType: input.targetType,
          targetId: input.targetId,
          details: input.details?.trim() || undefined,
          ...(input.metadata ?? {}),
        } as Prisma.InputJsonValue,
      },
      select: { id: true, reason: true, metadata: true },
    });

    const moderationCase = await tx.moderationCase.create({
      data: {
        source: "MEMBER_REPORT",
        severity,
        status: "NEW",
        subjectUserId: input.subjectUserId ?? input.reporterUserId,
        reporterUserId: input.reporterUserId,
        reportId: report.id,
        firstQueuedAt: new Date(),
        slaWarnAt: slaWindow.slaWarnAt,
        slaDueAt: slaWindow.slaDueAt,
        evidenceJson: {
          targetType: input.targetType,
          targetId: input.targetId,
        } as Prisma.InputJsonValue,
        metadata: {
          latestReason: input.reason.trim(),
        } as Prisma.InputJsonValue,
      },
      select: {
        id: true,
        severity: true,
        status: true,
      },
    });

    await writeCaseEvent({
      tx,
      caseId: moderationCase.id,
      type: "CREATED",
      actorId: input.reporterUserId,
      note: "Case opened from member report.",
      after: {
        reportId: report.id,
        severity,
        targetType: input.targetType,
      },
    });

    await writeAdminAudit({
      tx,
      actor: input.reporterUserId,
      action: "moderation.case.create_from_report",
      entityType: "moderation_case",
      entityId: moderationCase.id,
      after: {
        reportId: report.id,
        severity,
        status: moderationCase.status,
      },
      notes: input.reason.trim(),
    });

    return {
      reportId: report.id,
      caseId: moderationCase.id,
      severity,
    };
  });
}

export async function listModerationCases(filters?: {
  bucket?: "all" | "new" | "open" | "urgent" | "resolved" | null;
  status?: string | null;
  severity?: string | null;
  limit?: number;
}): Promise<ReturnType<typeof serializeCaseSummary>[]> {
  const where: Prisma.ModerationCaseWhereInput = {};
  if (filters?.bucket === "new") {
    where.status = "NEW";
  } else if (filters?.bucket === "open") {
    where.status = { in: ["OPEN", "REOPENED"] };
  } else if (filters?.bucket === "urgent") {
    where.status = { in: ["NEW", "OPEN", "REOPENED"] };
    where.severity = { in: ["HIGH", "CRITICAL"] };
  } else if (filters?.bucket === "resolved") {
    where.status = "RESOLVED";
  }
  if (filters?.status) {
    where.status = filters.status as Prisma.EnumModerationCaseStatusFilter;
  }
  if (filters?.severity) {
    where.severity = filters.severity as Prisma.EnumModerationCaseSeverityFilter;
  }

  const items = await prisma.moderationCase.findMany({
    where,
    orderBy: [{ severity: "desc" }, { createdAt: "desc" }],
    take: Math.min(200, Math.max(1, filters?.limit ?? 100)),
    include: {
      subjectUser: { select: { id: true, email: true } },
      reporterUser: { select: { id: true, email: true } },
      report: { select: { id: true, reason: true, metadata: true, createdAt: true } },
      _count: { select: { events: true } },
    },
  });

  return items.map((item) => serializeCaseSummary(item));
}

export async function getModerationCaseDetail(caseId: string) {
  const item = await loadCaseOrThrow(caseId);
  return {
    ...serializeCaseSummary(item),
    events: item.events.map((event) => ({
      id: event.id,
      type: event.type,
      actorId: event.actorId,
      note: event.note,
      before: event.before ?? null,
      after: event.after ?? null,
      metadata: event.metadata ?? null,
      createdAt: event.createdAt.toISOString(),
    })),
    subjectState: item.subjectUser
      ? {
          moderationState: item.subjectUser.moderationState,
          moderationReason: item.subjectUser.moderationReason,
          moderationUpdatedAt: item.subjectUser.moderationUpdatedAt?.toISOString() ?? null,
          selfieStatus: item.subjectUser.selfieStatus,
          faceCheckStatus: item.subjectUser.faceCheckStatus,
          launchMode: item.subjectUser.launchMode,
        }
      : null,
  };
}

export async function assignModerationCase(caseId: string, actorId: string, assigneeAdminId?: string | null) {
  return prisma.$transaction(async (tx) => {
    const current = await tx.moderationCase.findUnique({ where: { id: caseId } });
    if (!current) {
      throw new Error("moderation_case_not_found");
    }

    const updated = await tx.moderationCase.update({
      where: { id: caseId },
      data: {
        assigneeAdminId: assigneeAdminId ?? null,
        firstAssignedAt: assigneeAdminId && !current.firstAssignedAt ? new Date() : current.firstAssignedAt,
        status: current.status === "NEW" ? "OPEN" : current.status,
      },
    });

    await writeCaseEvent({
      tx,
      caseId,
      type: assigneeAdminId ? "ASSIGNED" : "UNASSIGNED",
      actorId,
      before: { assigneeAdminId: current.assigneeAdminId },
      after: { assigneeAdminId: updated.assigneeAdminId },
    });

    await writeAdminAudit({
      tx,
      actor: actorId,
      action: assigneeAdminId ? "moderation.case.assign" : "moderation.case.unassign",
      entityType: "moderation_case",
      entityId: caseId,
      before: { assigneeAdminId: current.assigneeAdminId },
      after: { assigneeAdminId: updated.assigneeAdminId },
    });

    return serializeCaseSummary({
      ...updated,
      subjectUser: null,
      reporterUser: null,
      report: null,
    });
  });
}

export async function updateModerationCaseSeverity(
  caseId: string,
  actorId: string,
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL",
  note?: string | null,
) {
  const slaWindow = buildSlaWindow(severity);
  return prisma.$transaction(async (tx) => {
    const current = await tx.moderationCase.findUnique({ where: { id: caseId } });
    if (!current) {
      throw new Error("moderation_case_not_found");
    }

    const updated = await tx.moderationCase.update({
      where: { id: caseId },
      data: {
        severity,
        slaWarnAt: slaWindow.slaWarnAt,
        slaDueAt: slaWindow.slaDueAt,
      },
    });

    await writeCaseEvent({
      tx,
      caseId,
      type: "SEVERITY_CHANGED",
      actorId,
      note: note ?? null,
      before: { severity: current.severity },
      after: { severity },
    });

    await writeAdminAudit({
      tx,
      actor: actorId,
      action: "moderation.case.severity",
      entityType: "moderation_case",
      entityId: caseId,
      before: { severity: current.severity },
      after: { severity },
      notes: note ?? null,
    });

    return serializeCaseSummary({
      ...updated,
      subjectUser: null,
      reporterUser: null,
      report: null,
    });
  });
}

export async function addModerationCaseNote(caseId: string, actorId: string, note: string) {
  return prisma.$transaction(async (tx) => {
    const current = await tx.moderationCase.findUnique({ where: { id: caseId } });
    if (!current) {
      throw new Error("moderation_case_not_found");
    }

    await writeCaseEvent({
      tx,
      caseId,
      type: "NOTE_ADDED",
      actorId,
      note,
    });

    await writeAdminAudit({
      tx,
      actor: actorId,
      action: "moderation.case.note",
      entityType: "moderation_case",
      entityId: caseId,
      notes: note,
    });

    return serializeCaseSummary({
      ...current,
      subjectUser: null,
      reporterUser: null,
      report: null,
    });
  });
}

export async function applyModerationCaseAction(
  caseId: string,
  actorId: string,
  action: ModerationCaseAction,
  note?: string | null,
) {
  return prisma.$transaction(async (tx) => {
    const current = await tx.moderationCase.findUnique({ where: { id: caseId } });
    if (!current) {
      throw new Error("moderation_case_not_found");
    }

    if (action === "reverify_user" && current.subjectUserId) {
      const lockedUsers = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "users" WHERE "id" = ${current.subjectUserId}::uuid FOR UPDATE
      `;
      if (lockedUsers.length !== 1) {
        throw new Error("moderation_subject_not_found");
      }
      await tx.faceCheckAttempt.updateMany({
        where: {
          userId: current.subjectUserId,
          status: { in: ["pending", "processing"] },
        },
        data: {
          status: "needs_retry",
          reasonCodes: ["reverify_required"],
          processingError: null,
        },
      });
    }

    const subjectBefore = await tx.user.findUnique({
      where: { id: current.subjectUserId },
      select: {
        id: true,
        moderationState: true,
        moderationReason: true,
        moderationUpdatedAt: true,
        selfieStatus: true,
        faceCheckStatus: true,
        faceCheckPassedAt: true,
      },
    });

    let subjectAfter = subjectBefore;
    const updateData = applyUserActionData(action, note?.trim() || action);
    if (subjectBefore && Object.keys(updateData).length) {
      subjectAfter = await tx.user.update({
        where: { id: current.subjectUserId },
        data: updateData,
        select: {
          id: true,
          moderationState: true,
          moderationReason: true,
          moderationUpdatedAt: true,
          selfieStatus: true,
          faceCheckStatus: true,
          faceCheckPassedAt: true,
        },
      });
    }

    const updatedCase = await tx.moderationCase.update({
      where: { id: caseId },
      data: {
        status: current.status === "NEW" ? "OPEN" : current.status,
        metadata: {
          ...(current.metadata && typeof current.metadata === "object" ? (current.metadata as Record<string, unknown>) : {}),
          lastAction: action,
          lastActionAt: new Date().toISOString(),
        } as Prisma.InputJsonValue,
      },
    });

    await writeCaseEvent({
      tx,
      caseId,
      type: "ACTION_APPLIED",
      actorId,
      note: note ?? null,
      before: subjectBefore ?? undefined,
      after: subjectAfter ?? undefined,
      metadata: {
        action,
      },
    });

    await writeAdminAudit({
      tx,
      actor: actorId,
      action: `moderation.case.action.${action}`,
      entityType: "moderation_case",
      entityId: caseId,
      before: subjectBefore ?? undefined,
      after: subjectAfter ?? undefined,
      notes: note ?? null,
    });

    return serializeCaseSummary({
      ...updatedCase,
      subjectUser: null,
      reporterUser: null,
      report: null,
    });
  });
}

export async function resolveModerationCase(caseId: string, actorId: string, resolutionSummary: string) {
  const trimmedSummary = resolutionSummary.trim();
  return prisma.$transaction(async (tx) => {
    const current = await tx.moderationCase.findUnique({ where: { id: caseId } });
    if (!current) {
      throw new Error("moderation_case_not_found");
    }

    const updated = await tx.moderationCase.update({
      where: { id: caseId },
      data: {
        status: "RESOLVED",
        resolvedAt: new Date(),
        resolutionSummary: trimmedSummary,
      },
    });

    await writeCaseEvent({
      tx,
      caseId,
      type: "RESOLVED",
      actorId,
      note: trimmedSummary,
      before: { status: current.status },
      after: { status: "RESOLVED" },
    });

    await writeAdminAudit({
      tx,
      actor: actorId,
      action: "moderation.case.resolve",
      entityType: "moderation_case",
      entityId: caseId,
      before: { status: current.status },
      after: { status: "RESOLVED" },
      notes: trimmedSummary,
    });

    return serializeCaseSummary({
      ...updated,
      subjectUser: null,
      reporterUser: null,
      report: null,
    });
  });
}

export async function reopenModerationCase(caseId: string, actorId: string, note?: string | null) {
  return prisma.$transaction(async (tx) => {
    const current = await tx.moderationCase.findUnique({ where: { id: caseId } });
    if (!current) {
      throw new Error("moderation_case_not_found");
    }

    const updated = await tx.moderationCase.update({
      where: { id: caseId },
      data: {
        status: "REOPENED",
        reopenedAt: new Date(),
        resolvedAt: null,
      },
    });

    await writeCaseEvent({
      tx,
      caseId,
      type: "REOPENED",
      actorId,
      note: note ?? null,
      before: { status: current.status },
      after: { status: "REOPENED" },
    });

    await writeAdminAudit({
      tx,
      actor: actorId,
      action: "moderation.case.reopen",
      entityType: "moderation_case",
      entityId: caseId,
      before: { status: current.status },
      after: { status: "REOPENED" },
      notes: note ?? null,
    });

    return serializeCaseSummary({
      ...updated,
      subjectUser: null,
      reporterUser: null,
      report: null,
    });
  });
}
