import { prisma } from "../lib/prisma";
import { env } from "../config/env";
import { sha256 } from "../lib/hash";
import {
  accountDeletionRequestsCounter,
  accountDeletionBlockedCounter,
  accountDeletionDurationHistogram,
  accountDeletionProviderFailureCounter
} from "../analytics/metrics";

export class AccountDeletionError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message);
  }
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
  payload: Record<string, unknown> = {}
) {
  const previous = await prisma.deletionAuditLog.findFirst({
    where: { requestId },
    orderBy: { createdAt: "desc" },
    select: { hash: true }
  });
  const prevHash = previous?.hash ?? "";
  const hash = sha256(`${prevHash}:${requestId}:${event}:${JSON.stringify(payload)}`);
  await prisma.deletionAuditLog.create({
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

export async function markAccountDeletionCompleted(requestId: string) {
  const request = await prisma.accountDeletionRequest.update({
    where: { id: requestId },
    data: { status: "completed", completedAt: new Date() },
    select: { userId: true, requestedAt: true }
  });
  accountDeletionRequestsCounter.add(1, { state: "completed" });
  const durationSeconds = request.requestedAt
    ? Math.max(0, (Date.now() - request.requestedAt.getTime()) / 1000)
    : 0;
  accountDeletionDurationHistogram.record(durationSeconds);
  await appendDeletionAuditLog(requestId, request.userId, "deletion_completed");
}

export function ensureDeletionKillSwitchOpen() {
  if (process.env.ACCOUNT_DELETION_KILL_SWITCH === "true") {
    accountDeletionBlockedCounter.add(1, { reason: "kill_switch" });
    throw new AccountDeletionError("ACCOUNT_DELETION_DISABLED", 503);
  }
}

export function recordProviderFailure(provider: string) {
  accountDeletionProviderFailureCounter.add(1, { provider });
}
