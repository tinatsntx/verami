import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { env } from "../config/env";
import { sha256 } from "../lib/hash";
import { createLogger } from "../lib/logger";
import {
  accountDeletionRequestsCounter,
  accountDeletionBlockedCounter,
  accountDeletionDurationHistogram,
  accountDeletionProviderFailureCounter
} from "../analytics/metrics";

type DbClient = PrismaClient | Prisma.TransactionClient;
const logger = createLogger("account-deletion");
const PLACEHOLDER_EMAIL_DOMAIN = "deleted.verami";

export class AccountDeletionError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message);
  }
}

function buildPlaceholderEmail(userId: string) {
  return `deleted+${userId}@${PLACEHOLDER_EMAIL_DOMAIN}`;
}

export async function requestAccountDeletion(userId: string, actor: string, reason?: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) {
    throw new AccountDeletionError("USER_NOT_FOUND", 404);
  }
  if (user.accountStatus === "deleted") {
    throw new AccountDeletionError("ACCOUNT_ALREADY_DELETED", 409);
  }
  if (user.accountStatus === "pending_deletion") {
    throw new AccountDeletionError("ACCOUNT_DELETION_ALREADY_REQUESTED", 409);
  }

  const graceMs = env.ACCOUNT_DELETION_GRACE_PERIOD_HOURS * 3600 * 1000;
  const executableAt = new Date(Date.now() + graceMs);

  const request = await prisma.accountDeletionRequest.create({
    data: {
      userId,
      actor,
      executableAt,
      reason
    }
  });

  await prisma.user.update({
    where: { id: userId },
    data: {
      accountStatus: "pending_deletion",
      deletionRequestedAt: new Date(),
      deletionExecutableAt: executableAt
    }
  });

  await appendDeletionAuditLog(request.id, userId, "deletion_requested", { actor });
  accountDeletionRequestsCounter.add(1, { state: "pending" });

  return {
    requestId: request.id,
    executableAt
  };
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
      payload,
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

export function ensureDeletionKillSwitch() {
  if (process.env.ACCOUNT_DELETION_KILL_SWITCH === "true") {
    accountDeletionBlockedCounter.add(1, { reason: "kill_switch" });
    throw new AccountDeletionError("ACCOUNT_DELETION_DISABLED", 503);
  }
}

export function recordProviderFailure(provider: string) {
  accountDeletionProviderFailureCounter.add(1, { provider });
}

async function scrubUserArtifacts(db: DbClient, userId: string) {
  const snapshot = await db.user.findUnique({
    where: { id: userId },
    select: { phoneNumber: true, accountStatus: true }
  });
  if (!snapshot) {
    throw new AccountDeletionError("USER_NOT_FOUND", 404);
  }
  const now = new Date();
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
        deletionExecutableAt: null
      }
    });
  }
  const deletePromises: Promise<unknown>[] = [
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
}

async function markBlocked(requestId: string, userId: string, error: unknown) {
  const reason = error instanceof Error ? error.message : String(error);
  try {
    await prisma.accountDeletionRequest.update({
      where: { id: requestId },
      data: {
        status: "blocked",
        blockedAt: new Date(),
        metadata: {
          error: reason
        }
      }
    });
    accountDeletionRequestsCounter.add(1, { state: "blocked" });
    accountDeletionBlockedCounter.add(1, { reason: "execution_failed" });
    await appendDeletionAuditLog(requestId, userId, "deletion_blocked", { error: reason });
  } catch (updateError) {
    logger.error({ err: updateError, requestId }, "Failed to mark account deletion request blocked");
  }
}

export async function executeDueAccountDeletions(limit = 25) {
  ensureDeletionKillSwitch();
  const pending = await prisma.accountDeletionRequest.findMany({
    where: {
      status: "pending",
      executableAt: { lte: new Date() }
    },
    orderBy: { executableAt: "asc" },
    take: limit
  });
  let processed = 0;
  for (const request of pending) {
    try {
      await prisma.$transaction(async (tx) => {
        await scrubUserArtifacts(tx, request.userId);
        await appendDeletionAuditLog(request.id, request.userId, "data_scrubbed", {}, tx);
        await markAccountDeletionCompleted(request.id, tx);
      });
      processed += 1;
    } catch (error) {
      logger.error({ err: error, requestId: request.id, userId: request.userId }, "Account deletion execution failed");
      await markBlocked(request.id, request.userId, error);
      recordProviderFailure("internal");
    }
  }
  return processed;
}
