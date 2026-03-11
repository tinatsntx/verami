import type {
  AccountDeletionRequest,
  AccountDeletionStatus,
  AccountStatus,
  Prisma,
  PrismaClient,
  User
} from "@prisma/client";
import { prisma } from "../lib/prisma";
import { env } from "../config/env";
import { sha256 } from "../lib/hash";
import { createLogger } from "../lib/logger";
import { publishEvent } from "../events/eventBus";
import { invalidateSessionCache } from "./sessionRegistry";
import { deleteStorageObjects, purgeCachesAndQueues, purgeSearchProviders } from "./deletionExternal";
import {
  accountDeletionRequestsCounter,
  accountDeletionBlockedCounter,
  accountDeletionDurationHistogram,
  accountDeletionProviderFailureCounter
} from "../analytics/metrics";
import {
  scrubTwilioResources,
  scrubEmailProviders,
  scrubAnalyticsProviders,
  scrubCrmRecords,
  purgeWarehouseRecords,
  closeBillingAccount
} from "./providerScrubbers";
import { sendDeletionStatusEmail } from "./emailService";

type DbClient = PrismaClient | Prisma.TransactionClient;

const logger = createLogger("account-deletion");
const PLACEHOLDER_EMAIL_DOMAIN = "deleted.verami";
const USER_STATE_FIELDS = {
  id: true,
  email: true,
  accountStatus: true,
  deletionRequestedAt: true,
  deletionExecutableAt: true,
  deletedAt: true,
  sessionRevokedAt: true,
  deletionHold: true,
  deletionHoldReason: true,
  billingStatus: true
} satisfies Prisma.UserSelect;

type UserSnapshot = Pick<
  User,
  | "id"
  | "email"
  | "accountStatus"
  | "deletionRequestedAt"
  | "deletionExecutableAt"
  | "deletedAt"
  | "sessionRevokedAt"
  | "deletionHold"
  | "deletionHoldReason"
  | "billingStatus"
>;
type RequestSnapshot = Pick<
  AccountDeletionRequest,
  | "id"
  | "status"
  | "requestedAt"
  | "executableAt"
  | "startedAt"
  | "completedAt"
  | "cancelledAt"
  | "blockedAt"
  | "force"
  | "reason"
>;

type ScrubArtifacts = {
  storageKeys: string[];
  email?: string | null;
  phoneNumber?: string | null;
  anonymousIds: string[];
};

export type AccountDeletionState = {
  status: AccountDeletionStatus | "none";
  phase: "none" | "scheduled" | "pending" | "in_progress" | "complete" | "blocked" | "cancelled";
  requestId?: string;
  force: boolean;
  requestedAt?: Date;
  executableAt?: Date;
  startedAt?: Date;
  completedAt?: Date;
  cancelledAt?: Date;
  blockedAt?: Date;
  gracePeriodHours: number;
  accountStatus: AccountStatus;
  holdActive: boolean;
  holdReason?: string | null;
  billingStatus: string;
};

export class AccountDeletionError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message);
  }
}

const ACTIVE_REQUEST_STATES: AccountDeletionStatus[] = ["pending", "in_progress"];

function buildPlaceholderEmail(userId: string) {
  return `deleted+${userId}@${PLACEHOLDER_EMAIL_DOMAIN}`;
}

function getGracePeriodMs(force: boolean) {
  if (force) return 0;
  return Math.max(0, env.ACCOUNT_DELETION_GRACE_PERIOD_HOURS) * 3600 * 1000;
}

function derivePhase(request?: RequestSnapshot, now = Date.now()): AccountDeletionState["phase"] {
  if (!request) return "none";
  if (request.status === "cancelled") return "cancelled";
  if (request.status === "blocked") return "blocked";
  if (request.status === "completed") return "complete";
  if (request.status === "in_progress") return "in_progress";
  if (request.status === "pending") {
    if (request.executableAt && request.executableAt.getTime() > now) {
      return "scheduled";
    }
    return "pending";
  }
  return "none";
}

function serializeState(user: UserSnapshot, request?: RequestSnapshot): AccountDeletionState {
  const now = Date.now();
  if (!request) {
    return {
      status: "none",
      phase: "none",
      gracePeriodHours: env.ACCOUNT_DELETION_GRACE_PERIOD_HOURS,
      force: false,
      accountStatus: user.accountStatus,
      holdActive: Boolean(user.deletionHold),
      holdReason: user.deletionHoldReason,
      billingStatus: user.billingStatus
    };
  }

  return {
    status: request.status,
    phase: derivePhase(request, now),
    requestId: request.id,
    requestedAt: request.requestedAt ?? undefined,
    executableAt: request.executableAt ?? undefined,
    startedAt: request.startedAt ?? undefined,
    completedAt: request.completedAt ?? undefined,
    cancelledAt: request.cancelledAt ?? undefined,
    blockedAt: request.blockedAt ?? undefined,
    gracePeriodHours: request.force ? 0 : env.ACCOUNT_DELETION_GRACE_PERIOD_HOURS,
    force: request.force ?? false,
    accountStatus: user.accountStatus,
    holdActive: Boolean(user.deletionHold),
    holdReason: user.deletionHoldReason,
    billingStatus: user.billingStatus
  };
}

async function loadUserSnapshot(userId: string, db: DbClient = prisma) {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: USER_STATE_FIELDS
  });
  if (!user) {
    throw new AccountDeletionError("USER_NOT_FOUND", 404);
  }
  return user;
}

async function loadLatestRequest(userId: string, db: DbClient = prisma) {
  return db.accountDeletionRequest.findFirst({
    where: { userId },
    orderBy: { createdAt: "desc" }
  });
}

export async function getAccountDeletionState(userId: string): Promise<AccountDeletionState> {
  const [user, request] = await Promise.all([loadUserSnapshot(userId), loadLatestRequest(userId)]);
  return serializeState(user, request ?? undefined);
}

export async function requestAccountDeletion(
  userId: string,
  actor: string,
  reason?: string,
  options: { force?: boolean } = {}
): Promise<AccountDeletionState> {
  ensureDeletionKillSwitch();
  const user = await loadUserSnapshot(userId);
  if (user.accountStatus === "deleted") {
    throw new AccountDeletionError("ACCOUNT_ALREADY_DELETED", 409);
  }
  if (user.deletionHold) {
    throw new AccountDeletionError("ACCOUNT_ON_HOLD", 423);
  }
  if (user.billingStatus && user.billingStatus !== "paid") {
    throw new AccountDeletionError("ACCOUNT_BILLING_OUTSTANDING", 423);
  }

  const existing = await prisma.accountDeletionRequest.findFirst({
    where: { userId, status: { in: ACTIVE_REQUEST_STATES } },
    orderBy: { createdAt: "desc" }
  });
  if (existing) {
    return serializeState(user, existing);
  }

  const force = Boolean(options.force);
  const graceMs = getGracePeriodMs(force);
  const executableAt = new Date(Date.now() + graceMs);

  const result = await prisma.$transaction(async (tx) => {
    const revokeAt = new Date();
    const request = await tx.accountDeletionRequest.create({
      data: {
        userId,
        actor,
        executableAt,
        reason,
        force
      }
    });

    const updatedUser = await tx.user.update({
      where: { id: userId },
      data: {
        accountStatus: "pending_deletion",
        deletionRequestedAt: new Date(),
        deletionExecutableAt: executableAt,
        sessionRevokedAt: revokeAt
      },
      select: USER_STATE_FIELDS
    });

    await appendDeletionAuditLog(request.id, userId, "deletion_requested", { actor, force }, tx);
    return { request, updatedUser };
  });

  await sendDeletionStatusEmail(user.email, "requested");

  publishEvent("account.deletion_requested", {
    userId,
    actor,
    reason,
    force
  });
  accountDeletionRequestsCounter.add(1, { state: "pending" });
  invalidateSessionCache(userId);

  return serializeState(result.updatedUser, result.request);
}

export async function cancelAccountDeletion(userId: string, actor: string): Promise<AccountDeletionState> {
  ensureDeletionKillSwitch();
  const request = await prisma.accountDeletionRequest.findFirst({
    where: { userId, status: "pending" },
    orderBy: { createdAt: "desc" }
  });
  if (!request) {
    throw new AccountDeletionError("NO_PENDING_REQUEST", 409);
  }

  const userRecord = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });

  const result = await prisma.$transaction(async (tx) => {
    await tx.accountDeletionRequest.update({
      where: { id: request.id },
      data: { status: "cancelled", cancelledAt: new Date() }
    });
    const updatedUser = await tx.user.update({
      where: { id: userId },
      data: {
        accountStatus: "active",
        deletionRequestedAt: null,
        deletionExecutableAt: null,
        sessionRevokedAt: null
      },
      select: USER_STATE_FIELDS
    });
    await appendDeletionAuditLog(request.id, userId, "deletion_cancelled", { actor }, tx);
    return updatedUser;
  });

  accountDeletionRequestsCounter.add(1, { state: "cancelled" });
  await sendDeletionStatusEmail(userRecord?.email, "cancelled");
  invalidateSessionCache(userId);
  return serializeState(result, {
    ...request,
    status: "cancelled",
    cancelledAt: new Date()
  });
}

export function ensureDeletionKillSwitch() {
  if (process.env.ACCOUNT_DELETION_KILL_SWITCH === "true") {
    accountDeletionBlockedCounter.add(1, { reason: "kill_switch" });
    throw new AccountDeletionError("ACCOUNT_DELETION_DISABLED", 503);
  }
}

export function recordProviderFailure(provider: string) {
  accountDeletionProviderFailureCounter.add(1, { provider });
}

export async function appendDeletionAuditLog(
  requestId: string,
  userId: string,
  event: string,
  payload: Record<string, unknown> = {},
  db: DbClient = prisma
) {
  const previous = await db.deletionAuditLog.findFirst({
    where: { requestId },
    orderBy: { createdAt: "desc" },
    select: { hash: true }
  });
  const prevHash = previous?.hash ?? "";
  const hash = sha256(`${prevHash}:${requestId}:${event}:${JSON.stringify(payload)}`);
  await db.deletionAuditLog.create({
    data: {
      requestId,
      userId,
      event,
      payload: payload as Prisma.InputJsonValue,
      hash,
      prevHash: prevHash || undefined
    }
  });
}

export async function markAccountDeletionCompleted(requestId: string, db: DbClient = prisma) {
  const request = await db.accountDeletionRequest.update({
    where: { id: requestId },
    data: { status: "completed", completedAt: new Date() },
    select: { userId: true, requestedAt: true }
  });
  accountDeletionRequestsCounter.add(1, { state: "completed" });
  const durationSeconds = request.requestedAt
    ? Math.max(0, (Date.now() - request.requestedAt.getTime()) / 1000)
    : 0;
  accountDeletionDurationHistogram.record(durationSeconds);
  await appendDeletionAuditLog(requestId, request.userId, "deletion_completed", {}, db);
}

function extractPhotoKeys(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }
  return [];
}

async function scrubUserArtifacts(db: DbClient, userId: string): Promise<ScrubArtifacts> {
  const snapshot = await db.user.findUnique({
    where: { id: userId },
    select: {
      email: true,
      phoneNumber: true,
      accountStatus: true,
      deletionRequestedAt: true,
      deletionExecutableAt: true
    }
  });
  if (!snapshot) {
    throw new AccountDeletionError("USER_NOT_FOUND", 404);
  }
  const now = new Date();
  const originalEmail = snapshot.email;
  const originalPhone = snapshot.phoneNumber;
  if (snapshot.accountStatus !== "deleted") {
    await db.user.update({
      where: { id: userId },
      data: {
        email: buildPlaceholderEmail(userId),
        phoneNumber: null,
        displayName: null,
        gender: "unspecified",
        verifiedAt: null,
        incognito: true,
        accountStatus: "deleted",
        deletedAt: now,
        deletionExecutableAt: null,
        deletionRequestedAt: snapshot.deletionRequestedAt ?? now
      }
    });
  }
  const storageKeys: string[] = [];
  const extended = db as any;
  if (extended?.profile?.findUnique) {
    const profile = await extended.profile.findUnique({
      where: { userId },
      select: { photos: true }
    });
    if (profile?.photos) {
      storageKeys.push(...extractPhotoKeys(profile.photos));
    }
  }
  const deletePromises: Promise<unknown>[] = [
    extended?.profile?.deleteMany ? extended.profile.deleteMany({ where: { userId } }) : Promise.resolve(),
    extended?.profileEmbedding?.deleteMany ? extended.profileEmbedding.deleteMany({ where: { userId } }) : Promise.resolve(),
    extended?.valuesMap?.deleteMany ? extended.valuesMap.deleteMany({ where: { userId } }) : Promise.resolve(),
    extended?.preferences?.deleteMany ? extended.preferences.deleteMany({ where: { userId } }) : Promise.resolve(),
    db.userContactPref.deleteMany({ where: { userId } }),
    db.conciergeOptIn.deleteMany({ where: { userId } }),
    db.conciergeMessageLog.deleteMany({ where: { userId } }),
    db.smsSendQuota.deleteMany({ where: { userId } }),
    db.dataDeletionRequest.deleteMany({ where: { userId } }),
    db.consent.deleteMany({ where: { userId } }),
    db.verificationSession.deleteMany({ where: { userId } }),
    db.experimentAssignment.deleteMany({ where: { userId } }),
    db.riskScore.deleteMany({ where: { userId } }),
    db.userLike.deleteMany({ where: { OR: [{ fromUserId: userId }, { toUserId: userId }] } }),
    db.report.deleteMany({ where: { OR: [{ reporterId: userId }, { subjectUserId: userId }] } }),
    db.moderationEvent.deleteMany({ where: { userId } })
  ];
  if (snapshot.phoneNumber) {
    deletePromises.push(
      db.inboundMessage.deleteMany({
        where: {
          OR: [{ fromE164: snapshot.phoneNumber }, { toE164: snapshot.phoneNumber }]
        }
      })
    );
  }
  await Promise.all(deletePromises);
  return { storageKeys, email: originalEmail, phoneNumber: originalPhone, anonymousIds: [`anon-${userId}`] };
}

async function markBlocked(requestId: string, userId: string, error: unknown, metricReason = "execution_failed") {
  const reason = error instanceof Error ? error.message : String(error);
  try {
    await prisma.accountDeletionRequest.update({
      where: { id: requestId },
      data: {
        status: "blocked",
        blockedAt: new Date(),
        metadata: {
          error: reason
        } as Prisma.InputJsonValue
      }
    });
    accountDeletionRequestsCounter.add(1, { state: "blocked" });
    accountDeletionBlockedCounter.add(1, { reason: metricReason });
    await appendDeletionAuditLog(requestId, userId, "deletion_blocked", { error: reason });
  } catch (updateError) {
    logger.error({ err: updateError, requestId }, "Failed to mark account deletion request blocked");
  }
}

export async function claimDueDeletionRequests(limit = 25) {
  ensureDeletionKillSwitch();
  const due = await prisma.accountDeletionRequest.findMany({
    where: {
      status: "pending",
      executableAt: { lte: new Date() }
    },
    orderBy: { executableAt: "asc" },
    take: limit
  });

  const targetUserIds = Array.from(new Set(due.map((r) => r.userId)));
  const targetUsers = await prisma.user.findMany({
    where: { id: { in: targetUserIds } },
    select: { id: true, deletionHold: true, deletionHoldReason: true, billingStatus: true }
  });
  const userLookup = new Map(targetUsers.map((u) => [u.id, u]));

  const claimed: string[] = [];
  for (const request of due) {
    const targetUser = userLookup.get(request.userId);
    if (!targetUser) {
      continue;
    }
    if (targetUser.deletionHold || (targetUser.billingStatus && targetUser.billingStatus !== "paid")) {
      await prisma.accountDeletionRequest.update({
        where: { id: request.id },
        data: {
          status: "blocked",
          blockedAt: new Date(),
          metadata: {
            reason: targetUser.deletionHold ? "LEGAL_HOLD" : "BILLING_BLOCK",
            holdReason: targetUser.deletionHoldReason
          }
        }
      });
      accountDeletionBlockedCounter.add(1, { reason: targetUser.deletionHold ? "legal_hold" : "billing" });
      continue;
    }
    const startedAt = new Date();
    const { count } = await prisma.accountDeletionRequest.updateMany({
      where: { id: request.id, status: "pending" },
      data: { status: "in_progress", startedAt }
    });
    if (count > 0) {
      claimed.push(request.id);
      accountDeletionRequestsCounter.add(1, { state: "in_progress" });
      await appendDeletionAuditLog(request.id, request.userId, "deletion_started", { startedAt });
    }
  }
  return claimed;
}

export async function runAccountDeletionEraser(requestId: string) {
  const request = await prisma.accountDeletionRequest.findUnique({
    where: { id: requestId }
  });
  if (!request) {
    return "missing";
  }
  if (request.status === "completed" || request.status === "cancelled" || request.status === "blocked") {
    return request.status;
  }
  if (request.status !== "in_progress") {
    return "skipped";
  }

  const gate = await prisma.user.findUnique({
    where: { id: request.userId },
    select: { email: true, deletionHold: true, deletionHoldReason: true, billingStatus: true }
  });
  if (!gate) {
    await markBlocked(request.id, request.userId, new Error("USER_NOT_FOUND"));
    return "blocked";
  }
  if (gate.deletionHold || (gate.billingStatus && gate.billingStatus !== "paid")) {
    const reason = gate.deletionHold ? "LEGAL_HOLD" : "BILLING_BLOCK";
    await markBlocked(request.id, request.userId, new Error(reason), gate.deletionHold ? "legal_hold" : "billing");
    await appendDeletionAuditLog(request.id, request.userId, "blocked_preflight", {
      reason,
      holdReason: gate.deletionHoldReason
    });
    if (gate.email) {
      await sendDeletionStatusEmail(gate.email, "blocked");
    }
    return "blocked";
  }

  let artifacts: ScrubArtifacts = { storageKeys: [], email: null, phoneNumber: null, anonymousIds: [] };
  try {
    await prisma.$transaction(async (tx) => {
      artifacts = await scrubUserArtifacts(tx, request.userId);
      await appendDeletionAuditLog(request.id, request.userId, "data_scrubbed", {}, tx);
      await markAccountDeletionCompleted(request.id, tx);
    });

    const storageResult = await deleteStorageObjects(request.userId, artifacts.storageKeys ?? []);
    await appendDeletionAuditLog(request.id, request.userId, "storage_objects_deleted", storageResult);

    const searchResult = await purgeSearchProviders(request.userId);
    await appendDeletionAuditLog(request.id, request.userId, "search_vectors_purged", searchResult);

    const cacheResult = await purgeCachesAndQueues(request.userId);
    await appendDeletionAuditLog(request.id, request.userId, "caches_purged", cacheResult);

    await runProviderStep(
      request,
      "twilio",
      "twilio_scrubbed",
      () => scrubTwilioResources(request.userId, artifacts?.phoneNumber ?? undefined),
      artifacts
    );
    await runProviderStep(
      request,
      "email",
      "email_provider_scrubbed",
      () => scrubEmailProviders(artifacts?.email ?? undefined),
      artifacts
    );
    await runProviderStep(
      request,
      "analytics",
      "analytics_scrubbed",
      () => scrubAnalyticsProviders(request.userId, artifacts?.anonymousIds ?? []),
      artifacts
    );
    await runProviderStep(
      request,
      "crm",
      "crm_scrubbed",
      () => scrubCrmRecords(request.userId, artifacts?.email ?? undefined),
      artifacts
    );
    await runProviderStep(
      request,
      "warehouse",
      "warehouse_scrubbed",
      () => purgeWarehouseRecords(request.userId, artifacts?.email ?? undefined),
      artifacts
    );
    await runProviderStep(
      request,
      "billing",
      "billing_closed",
      () => closeBillingAccount(request.userId, artifacts?.email ?? undefined),
      artifacts
    );

    if (artifacts?.email) {
      await sendDeletionStatusEmail(artifacts.email, "completed");
    }
    return "completed";
  } catch (error) {
    logger.error({ err: error, requestId: request.id, userId: request.userId }, "Account deletion execution failed");
    await markBlocked(request.id, request.userId, error);
    recordProviderFailure("internal");
    if (artifacts?.email) {
      await sendDeletionStatusEmail(artifacts.email, "blocked");
    }
    return "blocked";
  }
}

async function runProviderStep<T>(
  request: { id: string; userId: string },
  provider: string,
  eventName: string,
  fn: () => Promise<T>,
  artifacts: ScrubArtifacts | null
) {
  try {
    const result = await fn();
    await appendDeletionAuditLog(request.id, request.userId, eventName, result ?? {}, prisma);
    return result;
  } catch (error) {
    recordProviderFailure(provider);
    await appendDeletionAuditLog(
      request.id,
      request.userId,
      `${eventName}_failed`,
      {
        error: error instanceof Error ? error.message : String(error),
        email: artifacts?.email,
        phone: artifacts?.phoneNumber
      } as Record<string, unknown>,
      prisma
    );
    throw error;
  }
}
