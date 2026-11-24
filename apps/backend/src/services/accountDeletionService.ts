import { createHmac, randomBytes, timingSafeEqual } from "crypto";

import type { Prisma } from "../prismaClient";
import { prisma } from "../db/prisma";
import { AppError } from "../middleware/errors";
import { isMembershipActive } from "./membershipService";
import { readStableRuntimeSecret } from "../config/runtimeSecrets";
import { finishRetentionJobRun, purgeUserSensitiveArtifacts } from "./retentionOps";
import { hashDeletedIdentity } from "./deletedIdentity";
import { suppressEmailForDeletion, ensureEmailPreference, serializeEmailPreference } from "./emailPreferences";
import { purgeMemberUnlinkedData, type MemberUnlinkedDataPurgeSummary } from "./memberUnlinkedData";
import { loadMemberMatchScope, purgeMemberMatchData, type MemberMatchDataPurgeSummary } from "./memberMatchData";
import { countOpenMemberStakes } from "./memberStakeHolds";
import {
  cancelMemberPaypalSubscriptions,
  listSubscriptionsNeedingPaypalCall,
  type MemberSubscriptionCancelSummary,
} from "./memberSubscriptionCancel";
import { loadAccountExportSections } from "./accountDataExportSections";

const DEFAULT_GRACE_DAYS = 30;
const DEFAULT_EXPORT_TTL_DAYS = 7;
const REAUTH_TTL_MS = 15 * 60 * 1000;
/** A due deletion with an open Date Stake, or a failed subscription cancel, is re-checked after this many hours. */
export const ACCOUNT_DELETION_POSTPONE_HOURS = 24;
/** Consecutive failed subscription-cancel runs after which the request is blocked for support. */
export const SUBSCRIPTION_CANCEL_MAX_ATTEMPTS = 7;
/** Plan statuses under which a PayPal subscription can still charge the member. */
const BILLABLE_PLAN_STATUSES = new Set(["active_trial", "active_paid", "past_due"]);
/** Reason on the requests deleteAccountAsAdmin creates. */
const ADMIN_DELETE_REASON = "admin_delete";

type DeletionStatus = "none" | "pending" | "in_progress" | "cancelled" | "completed" | "blocked";
type DeletionPhase = "none" | "scheduled" | "pending" | "in_progress" | "complete" | "blocked" | "cancelled";

export type AccountDeletionState = {
  status: DeletionStatus;
  phase: DeletionPhase;
  requestId?: string;
  force: boolean;
  requestedAt?: string;
  executableAt?: string;
  startedAt?: string;
  completedAt?: string;
  cancelledAt?: string;
  blockedAt?: string;
  gracePeriodHours: number;
  accountStatus: string;
  holdActive: boolean;
  holdReason?: string | null;
  billingStatus: string;
  postponement?: DeletionPostponement | null;
  /** "paypal" while the member has a PayPal subscription that can still bill; no provider ids. */
  subscriptionNotice?: "paypal" | null;
};

export type DeletionPostponement = {
  reason: "open_stake" | "subscription_cancel_failed";
  nextCheckAt: string;
};

export type DeletionReauthProof = {
  timestamp: number;
  signature: string;
};

export type PrivacyReauthIntent = "deletion" | "export" | "cancel_deletion";

export type DataExportSummary = {
  jobId: string;
  status: string;
  expiresAt?: string;
  downloadToken?: string | null;
};

type ArtifactPurgeSummary = {
  selfieKeysDeleted: number;
  faceCheckKeysDeleted: number;
  chemistryKeysDeleted: number;
};

type AccountDeletionProcessingSummary = {
  scanned: number;
  completed: number;
  alreadyDeleted: number;
  blocked: number;
  postponed: number;
  skipped: number;
  exportsExpired: number;
  artifactPurge: ArtifactPurgeSummary;
};

function parsePositiveInteger(value: string | undefined, fallback: number): number {
  if (typeof value !== "string") {
    return fallback;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}

function getGraceDays(): number {
  return parsePositiveInteger(process.env.ACCOUNT_DELETION_GRACE_DAYS, DEFAULT_GRACE_DAYS);
}

function getExportTtlDays(): number {
  return parsePositiveInteger(process.env.ACCOUNT_DELETION_EXPORT_TTL_DAYS, DEFAULT_EXPORT_TTL_DAYS);
}

function getGracePeriodHours(): number {
  return getGraceDays() * 24;
}

function toRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, unknown>;
}

export function ensureDeletedIdentityMetadata(
  existing: unknown,
  deletingEmail: string | null | undefined,
): Record<string, unknown> {
  const current = toRecord(existing);
  if (typeof current.deletedIdentityHash === "string" && current.deletedIdentityHash.length > 0) {
    return current;
  }
  if (deletingEmail) {
    return { ...current, deletedIdentityHash: hashDeletedIdentity(deletingEmail) };
  }
  throw new Error("deleted_identity_hash_missing");
}

function serializeJobError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

const SAFE_ERROR_CODE = /^[A-Za-z0-9_.:-]{1,64}$/;
// Messages the code throws itself are snake_case identifiers (e.g. deleted_identity_hash_missing).
const INTERNAL_ERROR_MESSAGE = /^[a-z][a-z0-9_]{2,63}$/;

/**
 * A code and class that are safe to store and log. Raw messages are never kept: Prisma and
 * provider errors can carry emails, ids or query values.
 */
function describeDeletionError(error: unknown): { code: string; errorClass: string } {
  const raw = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
  const message = error instanceof Error ? error.message : "";
  const code =
    typeof raw === "string" && SAFE_ERROR_CODE.test(raw)
      ? raw
      : INTERNAL_ERROR_MESSAGE.test(message)
        ? message
        : "unknown";
  const name = error instanceof Error ? error.name : typeof error;
  return { code, errorClass: SAFE_ERROR_CODE.test(name) ? name : "unknown" };
}

function buildExpiredExportPayload(existingPayload: unknown): Record<string, unknown> {
  const previous = toRecord(existingPayload);
  const omitted = Array.isArray(previous.omitted)
    ? previous.omitted.filter((entry): entry is string => typeof entry === "string")
    : [];
  if (!omitted.includes("payload_pruned_after_expiry")) {
    omitted.push("payload_pruned_after_expiry");
  }
  return {
    expired: true,
    omitted,
  };
}

function buildDeletionMetadata(
  existing: unknown,
  patch: {
    artifactPurge?: ArtifactPurgeSummary;
    unlinkedDataPurge?: MemberUnlinkedDataPurgeSummary;
    matchDataPurge?: MemberMatchDataPurgeSummary;
    subscriptionCancel?: MemberSubscriptionCancelSummary;
    exportsExpired?: number;
    error?: string | null;
    errorClass?: string;
    status: "completed" | "blocked";
    processedAt?: Date;
  },
): Record<string, unknown> {
  const current = toRecord(existing);
  return {
    ...current,
    accountDeletion: {
      ...toRecord(current.accountDeletion),
      status: patch.status,
      processedAt: (patch.processedAt ?? new Date()).toISOString(),
      exportsExpired: patch.exportsExpired ?? 0,
      artifactPurge: patch.artifactPurge ?? null,
      ...(patch.unlinkedDataPurge ? { unlinkedDataPurge: patch.unlinkedDataPurge } : {}),
      ...(patch.matchDataPurge ? { matchDataPurge: patch.matchDataPurge } : {}),
      ...(patch.subscriptionCancel ? { subscriptionCancel: patch.subscriptionCancel } : {}),
      error: patch.error ?? null,
      ...(patch.errorClass ? { errorClass: patch.errorClass } : {}),
    },
  };
}

async function createRetentionJobRun(dryRun = false) {
  return prisma.retentionJobRun.create({
    data: {
      kind: "ACCOUNT_DELETION_PROCESSING",
      status: "RUNNING",
      dryRun,
      createdBy: "system",
    },
    select: {
      id: true,
    },
  });
}

async function expireUserExportsTx(
  tx: Prisma.TransactionClient,
  userId: string,
  now: Date,
): Promise<number> {
  const jobs = await tx.accountDataExportJob.findMany({
    where: { userId },
    select: {
      id: true,
      payload: true,
    },
  });

  for (const job of jobs) {
    await tx.accountDataExportJob.update({
      where: { id: job.id },
      data: {
        status: "expired",
        expiresAt: now,
        downloadToken: `${job.id}-expired`,
        payload: buildExpiredExportPayload(job.payload) as any,
      },
    });
  }

  return jobs.length;
}

/**
 * Keeps the request pending and re-checks it later. The attempts counter counts consecutive
 * subscription-cancel failures only: any other postponement replaces `postponed` and so
 * restarts it. Returns "exhausted" once the limit is reached, so the caller blocks the request.
 */
async function postponeForFailedSubscriptionCancel(
  requestId: string,
  metadata: unknown,
  now: Date,
): Promise<"postponed" | "skipped" | "exhausted"> {
  const current = toRecord(metadata);
  const previous = toRecord(current.postponed);
  const previousAttempts =
    previous.reason === "subscription_cancel_failed" && typeof previous.attempts === "number" ? previous.attempts : 0;
  const attempts = previousAttempts + 1;
  if (attempts >= SUBSCRIPTION_CANCEL_MAX_ATTEMPTS) {
    return "exhausted";
  }
  const nextCheckAt = new Date(now.getTime() + ACCOUNT_DELETION_POSTPONE_HOURS * 60 * 60 * 1000);
  const updated = await prisma.accountDeletionRequest.updateMany({
    where: { id: requestId, status: "pending" },
    data: {
      executableAt: nextCheckAt,
      metadata: {
        ...current,
        postponed: {
          reason: "subscription_cancel_failed",
          checkedAt: now.toISOString(),
          nextCheckAt: nextCheckAt.toISOString(),
          attempts,
        },
      } as any,
    },
  });
  return updated.count > 0 ? "postponed" : "skipped";
}

export type AccountDeletionProcessingOptions = {
  /**
   * Default true. False for runs inside a member's HTTP request: a due request whose member has
   * a subscription to check at PayPal is left untouched (skipped) for the scheduled run.
   */
  allowExternalCalls?: boolean;
};

/** Inline runs from member requests never wait on PayPal calls for other members. */
const INLINE_PROCESSING: AccountDeletionProcessingOptions = { allowExternalCalls: false };

/** What processing one due request did; the caller records a blocked outcome. */
type AccountDeletionRequestOutcome =
  | { kind: "completed"; exportsExpired: number; artifactPurge: ArtifactPurgeSummary }
  | { kind: "already_deleted"; exportsExpired: number; artifactPurge: ArtifactPurgeSummary }
  | { kind: "postponed"; reason: DeletionPostponement["reason"]; artifactPurge: ArtifactPurgeSummary }
  | { kind: "skipped"; artifactPurge: ArtifactPurgeSummary }
  | {
      kind: "blocked";
      code: string;
      errorClass: string;
      /** The committed metadata read before the failure. */
      existingMetadata: unknown;
      artifactPurge: ArtifactPurgeSummary;
    };

/**
 * Processes one deletion request: pre-check, stake check, subscription cancel at PayPal, then the
 * purge and the user delete in one transaction. Postponements are written here; a failure is
 * returned as "blocked" with a sanitized code and nothing about it is written.
 */
async function processAccountDeletionRequest(
  request: { id: string; userId: string },
  allowExternalCalls: boolean,
): Promise<AccountDeletionRequestOutcome> {
  const now = new Date();
  let artifactPurge: ArtifactPurgeSummary = {
    selfieKeysDeleted: 0, faceCheckKeysDeleted: 0, chemistryKeysDeleted: 0,
  };
  // Read before and again inside the transaction; still the committed value if it rolls back.
  let existingMetadata: unknown;

  try {
    // PayPal is never called inside the transaction. These reads take no lasting locks; the
    // transaction below re-checks everything under its own locks.
    const precheck = await prisma.accountDeletionRequest.findUnique({
      where: { id: request.id },
      select: { status: true, userId: true, metadata: true },
    });
    if (!precheck || precheck.status !== "pending") {
      return { kind: "skipped", artifactPurge };
    }
    existingMetadata = precheck.metadata;
    if (!allowExternalCalls && (await listSubscriptionsNeedingPaypalCall(prisma, precheck.userId)).length) {
      return { kind: "skipped", artifactPurge };
    }
    // With an open stake the subscription step is skipped; the transaction postpones as before.
    let subscriptionCancel: MemberSubscriptionCancelSummary | undefined;
    let settledSubscriptionIds: string[] = [];
    const precheckScope = await loadMemberMatchScope(prisma, precheck.userId);
    if ((await countOpenMemberStakes(prisma, precheck.userId, precheckScope, now)) === 0) {
      const cancelResult = await cancelMemberPaypalSubscriptions(prisma, precheck.userId, { allowExternalCalls });
      if (cancelResult.deferred) {
        return { kind: "skipped", artifactPurge };
      }
      subscriptionCancel = cancelResult.summary;
      settledSubscriptionIds = cancelResult.checkedIds;
      if (subscriptionCancel.failed > 0) {
        // A subscription that may still bill: nothing is deleted.
        const outcome = await postponeForFailedSubscriptionCancel(request.id, precheck.metadata, now);
        if (outcome === "exhausted") {
          throw new Error("subscription_cancel_failed");
        }
        return outcome === "postponed"
          ? { kind: "postponed", reason: "subscription_cancel_failed", artifactPurge }
          : { kind: "skipped", artifactPurge };
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${request.userId}::uuid FOR UPDATE`;
      const current = await tx.accountDeletionRequest.findUnique({
        where: { id: request.id },
        select: { status: true, userId: true, metadata: true },
      });
      if (!current || current.status !== "pending") {
        return {
          outcome: "skipped" as const,
          exportsExpired: 0,
        };
      }
      existingMetadata = current.metadata;

      // Before anything destructive (storage purge included): a stake that may still hold
      // a payment authorization postpones the deletion. No money action is taken here.
      const matchScope = await loadMemberMatchScope(tx, current.userId);
      const openStakes = await countOpenMemberStakes(tx, current.userId, matchScope, now);
      if (openStakes > 0) {
        const nextCheckAt = new Date(now.getTime() + ACCOUNT_DELETION_POSTPONE_HOURS * 60 * 60 * 1000);
        await tx.accountDeletionRequest.update({
          where: { id: request.id },
          data: {
            executableAt: nextCheckAt,
            metadata: {
              ...toRecord(current.metadata),
              postponed: {
                reason: "open_stake",
                checkedAt: now.toISOString(),
                nextCheckAt: nextCheckAt.toISOString(),
                count: openStakes,
              },
            } as any,
          },
        });
        return {
          outcome: "postponed" as const,
          exportsExpired: 0,
        };
      }
      // The stake settled after the pre-check, so subscriptions were not checked: next run.
      if (!subscriptionCancel) {
        return {
          outcome: "skipped" as const,
          exportsExpired: 0,
        };
      }
      // Database-only recheck under the user lock: a subscription the pre-check did not settle
      // (e.g. created since) may bill, so leave the request for the next run.
      const needingCall = await listSubscriptionsNeedingPaypalCall(tx, current.userId);
      if (needingCall.some((id) => !settledSubscriptionIds.includes(id))) {
        return {
          outcome: "skipped" as const,
          exportsExpired: 0,
        };
      }

      artifactPurge = await purgeUserSensitiveArtifacts(request.userId, tx);
      await tx.profilePhotoUpload.deleteMany({ where: { userId: request.userId } });
      const deletingUser = await tx.user.findUnique({
        where: { id: current.userId },
        select: { email: true },
      });
      const deletionMetadata = ensureDeletedIdentityMetadata(current.metadata, deletingUser?.email);
      if (deletingUser?.email) await suppressEmailForDeletion(tx, deletingUser.email, true);
      const unlinkedDataPurge = await purgeMemberUnlinkedData(tx, {
        userId: current.userId,
        email: deletingUser?.email,
      });
      const matchDataPurge = await purgeMemberMatchData(tx, current.userId, matchScope);

      await tx.accountDeletionRequest.update({
        where: { id: request.id },
        data: {
          status: "in_progress",
          startedAt: now,
        },
      });

      const exportsExpired = await expireUserExportsTx(tx, current.userId, now);

      try {
        await tx.user.delete({
          where: { id: current.userId },
        });
      } catch (error: any) {
        if (error?.code === "P2025") {
          await tx.accountDeletionRequest.update({
            where: { id: request.id },
            data: {
              status: "completed",
              completedAt: now,
              metadata: buildDeletionMetadata(deletionMetadata, {
                status: "completed",
                processedAt: now,
                artifactPurge,
                unlinkedDataPurge,
                matchDataPurge,
                subscriptionCancel,
                exportsExpired,
              }) as any,
            },
          });
          return {
            outcome: "already_deleted" as const,
            exportsExpired,
          };
        } else {
          throw error;
        }
      }

      await tx.accountDeletionRequest.update({
        where: { id: request.id },
        data: {
          status: "completed",
          completedAt: now,
          metadata: buildDeletionMetadata(deletionMetadata, {
            status: "completed",
            processedAt: now,
            artifactPurge,
            unlinkedDataPurge,
            matchDataPurge,
            subscriptionCancel,
            exportsExpired,
          }) as any,
        },
      });

      return {
        outcome: "completed" as const,
        exportsExpired,
      };
    }, { timeout: 60_000 });

    if (result.outcome === "postponed") {
      return { kind: "postponed", reason: "open_stake", artifactPurge };
    }
    if (result.outcome === "skipped") return { kind: "skipped", artifactPurge };
    return { kind: result.outcome, exportsExpired: result.exportsExpired, artifactPurge };
  } catch (error: unknown) {
    const { code, errorClass } = describeDeletionError(error);
    return { kind: "blocked", code, errorClass, existingMetadata, artifactPurge };
  }
}

export async function processDueAccountDeletionRequestsDetailed(
  limit = 20,
  options: AccountDeletionProcessingOptions = {},
): Promise<AccountDeletionProcessingSummary> {
  const allowExternalCalls = options.allowExternalCalls !== false;
  const due = await prisma.accountDeletionRequest.findMany({
    where: {
      status: "pending",
      executableAt: { lte: new Date() },
    },
    orderBy: { executableAt: "asc" },
    take: limit,
    select: { id: true, userId: true },
  });

  const summary: AccountDeletionProcessingSummary = {
    scanned: due.length,
    completed: 0,
    alreadyDeleted: 0,
    blocked: 0,
    postponed: 0,
    skipped: 0,
    exportsExpired: 0,
    artifactPurge: {
      selfieKeysDeleted: 0,
      faceCheckKeysDeleted: 0,
      chemistryKeysDeleted: 0,
    },
  };

  for (const request of due) {
    const outcome = await processAccountDeletionRequest(request, allowExternalCalls);
    const { artifactPurge } = outcome;
    summary.artifactPurge.selfieKeysDeleted += artifactPurge.selfieKeysDeleted;
    summary.artifactPurge.faceCheckKeysDeleted += artifactPurge.faceCheckKeysDeleted;
    summary.artifactPurge.chemistryKeysDeleted += artifactPurge.chemistryKeysDeleted;
    if (outcome.kind === "completed") {
      summary.completed += 1;
      summary.exportsExpired += outcome.exportsExpired;
    } else if (outcome.kind === "already_deleted") {
      summary.alreadyDeleted += 1;
      summary.exportsExpired += outcome.exportsExpired;
    } else if (outcome.kind === "postponed") {
      summary.postponed += 1;
    } else if (outcome.kind === "skipped") {
      summary.skipped += 1;
    } else {
      summary.blocked += 1;
      console.error(JSON.stringify({ event: "account_deletion.blocked", requestId: request.id, code: outcome.code }));
      await prisma.accountDeletionRequest.update({
        where: { id: request.id },
        data: {
          status: "blocked",
          blockedAt: new Date(),
          metadata: buildDeletionMetadata(outcome.existingMetadata, {
            status: "blocked",
            processedAt: new Date(),
            artifactPurge,
            error: outcome.code,
            errorClass: outcome.errorClass,
          }) as any,
        },
      });
    }
  }

  return summary;
}

function reauthSecret(): string {
  return readStableRuntimeSecret("ACCOUNT_DELETION_REAUTH_SECRET", ["JWT_SECRET", "JWT_ACCESS_SECRET"]);
}

function signProof(userId: string, timestamp: number, intent: PrivacyReauthIntent): string {
  return createHmac("sha256", reauthSecret())
    .update(`account-privacy:v2:${userId}:${intent}:${timestamp}`)
    .digest("hex");
}

function isActiveFutureDate(value: Date | null | undefined): value is Date {
  return Boolean(value && value.getTime() > Date.now());
}

function resolveBillingStatus(user: { planStatus: string; membershipActiveUntil: Date | null }): string {
  return isMembershipActive(user) ? "active_membership" : "inactive";
}

function resolveMembershipAccessEndDate(user: {
  planStatus: string;
  membershipActiveUntil: Date | null;
}): Date {
  const now = new Date();
  if (isActiveFutureDate(user.membershipActiveUntil)) {
    return user.membershipActiveUntil;
  }
  if (isMembershipActive(user)) {
    return new Date(now.getTime() + DEFAULT_GRACE_DAYS * 24 * 60 * 60 * 1000);
  }
  return now;
}

function iso(value: Date | null | undefined): string | undefined {
  return value ? value.toISOString() : undefined;
}

function phaseFromRequest(request?: {
  status: string;
  executableAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
  cancelledAt: Date | null;
  blockedAt: Date | null;
} | null): DeletionPhase {
  if (!request) {
    return "none";
  }
  if (request.status === "cancelled") {
    return "cancelled";
  }
  if (request.status === "completed") {
    return "complete";
  }
  if (request.status === "blocked") {
    return "blocked";
  }
  if (request.status === "in_progress") {
    return "in_progress";
  }
  if (request.executableAt.getTime() > Date.now()) {
    return "scheduled";
  }
  return "pending";
}

function mapStatus(status?: string | null): DeletionStatus {
  if (status === "pending" || status === "in_progress" || status === "cancelled" || status === "completed" || status === "blocked") {
    return status;
  }
  return "none";
}

/** Only a still-pending request can be waiting; completion or cancellation clears it. */
function postponementFromRequest(request?: { status: string; metadata?: unknown } | null): DeletionPostponement | null {
  if (request?.status !== "pending") return null;
  const postponed = toRecord(toRecord(request.metadata).postponed);
  if (postponed.reason !== "open_stake" && postponed.reason !== "subscription_cancel_failed") return null;
  if (typeof postponed.nextCheckAt !== "string") return null;
  return { reason: postponed.reason, nextCheckAt: postponed.nextCheckAt };
}

/** A PayPal subscription id with a plan status that can still be charged (set by applyMembershipStatus). */
function subscriptionNoticeFor(user: { planStatus: string; paypalSubscriptionId?: string | null }): "paypal" | null {
  return user.paypalSubscriptionId && BILLABLE_PLAN_STATUSES.has(user.planStatus) ? "paypal" : null;
}

function serializeState(
  user: { planStatus: string; membershipActiveUntil: Date | null; paypalSubscriptionId?: string | null },
  request?: {
    id: string;
    status: string;
    force: boolean;
    requestedAt: Date;
    executableAt: Date;
    startedAt: Date | null;
    completedAt: Date | null;
    cancelledAt: Date | null;
    blockedAt: Date | null;
    metadata?: unknown;
  } | null,
): AccountDeletionState {
  return {
    status: mapStatus(request?.status),
    phase: phaseFromRequest(request),
    requestId: request?.id,
    force: Boolean(request?.force),
    requestedAt: iso(request?.requestedAt),
    executableAt: iso(request?.executableAt),
    startedAt: iso(request?.startedAt),
    completedAt: iso(request?.completedAt),
    cancelledAt: iso(request?.cancelledAt),
    blockedAt: iso(request?.blockedAt),
    gracePeriodHours: getGracePeriodHours(),
    accountStatus: request?.status === "completed" ? "deleted" : "active",
    holdActive: false,
    holdReason: null,
    billingStatus: resolveBillingStatus(user),
    postponement: postponementFromRequest(request),
    subscriptionNotice: subscriptionNoticeFor(user),
  };
}

async function latestDeletionRequest(userId: string) {
  return prisma.accountDeletionRequest.findFirst({
    // A refused admin delete (cancelled admin request) is not the member's own deletion state.
    // Spelled out because reason is nullable and NOT would drop rows whose reason is null.
    where: {
      userId,
      OR: [{ status: { not: "cancelled" } }, { reason: null }, { reason: { not: ADMIN_DELETE_REASON } }],
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      status: true,
      force: true,
      requestedAt: true,
      executableAt: true,
      startedAt: true,
      completedAt: true,
      cancelledAt: true,
      blockedAt: true,
      metadata: true,
    },
  });
}

export function issueDeletionReauthProof(userId: string, intent: PrivacyReauthIntent): DeletionReauthProof {
  const timestamp = Date.now();
  return {
    timestamp,
    signature: signProof(userId, timestamp, intent),
  };
}

export function verifyDeletionReauthProof(
  userId: string,
  timestampHeader: string | undefined,
  signatureHeader: string | undefined,
  intent: PrivacyReauthIntent,
): void {
  const timestamp = Number(timestampHeader);
  if (!/^[1-9]\d*$/.test(timestampHeader ?? "") || !Number.isSafeInteger(timestamp)) {
    throw new AppError(401, "reauth_required", "Re-authentication is required.");
  }
  if (!signatureHeader || !signatureHeader.trim().length) {
    throw new AppError(401, "reauth_required", "Re-authentication is required.");
  }
  const age = Date.now() - timestamp;
  if (age < 0 || age > REAUTH_TTL_MS) {
    throw new AppError(401, "reauth_expired", "Re-authentication has expired. Please confirm again.");
  }
  const expected = Buffer.from(signProof(userId, timestamp, intent), "utf8");
  const provided = Buffer.from(signatureHeader, "utf8");
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
    throw new AppError(401, "reauth_invalid", "Re-authentication could not be verified.");
  }
}

export async function processDueAccountDeletionRequests(
  limit = 20,
  options: AccountDeletionProcessingOptions = {},
): Promise<number> {
  const summary = await processDueAccountDeletionRequestsDetailed(limit, options);
  return summary.completed + summary.alreadyDeleted;
}

export async function runAccountDeletionProcessingJob(limit = 20): Promise<AccountDeletionProcessingSummary> {
  const jobRun = await createRetentionJobRun(false);
  try {
    const summary = await processDueAccountDeletionRequestsDetailed(limit);
    // A blocked request is an error for job health (pilotHealth counts FAILED runs).
    await finishRetentionJobRun({
      jobRunId: jobRun.id,
      status: summary.blocked > 0 ? "FAILED" : "SUCCEEDED",
      summary,
      error: summary.blocked > 0 ? `blocked_requests:${summary.blocked}` : null,
    });
    return summary;
  } catch (error) {
    await finishRetentionJobRun({
      jobRunId: jobRun.id,
      status: "FAILED",
      error: serializeJobError(error),
    });
    throw error;
  }
}

export type AdminAccountDeletionResult =
  | { status: "deleted" }
  | { status: "not_found" }
  | { status: "open_stake" }
  | { status: "subscription_cancel_failed" }
  | { status: "failed"; code: string };

type AdminAccountDeletionRefusal = Exclude<AdminAccountDeletionResult, { status: "deleted" | "not_found" }>;

function adminRefusalFor(
  outcome: Exclude<AccountDeletionRequestOutcome, { kind: "completed" | "already_deleted" }>,
): AdminAccountDeletionRefusal {
  if (outcome.kind === "postponed") return { status: outcome.reason };
  if (outcome.kind === "blocked") return { status: "failed", code: outcome.code };
  return { status: "failed", code: "deletion_skipped" };
}

/**
 * Admin deletion runs the member deletion path on a request of its own (forced, due now), with
 * PayPal calls allowed. Anything short of completion cancels that request, so no admin request is
 * left pending or blocked; a request the member created is never read or changed here.
 */
export async function deleteAccountAsAdmin(userId: string): Promise<AdminAccountDeletionResult> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user) return { status: "not_found" };

  const now = new Date();
  const created = await prisma.accountDeletionRequest.create({
    data: {
      userId,
      status: "pending",
      reason: ADMIN_DELETE_REASON,
      force: true,
      requestedAt: now,
      executableAt: now,
      metadata: { deletedIdentityHash: hashDeletedIdentity(user.email), source: "admin_delete" },
    },
    select: { id: true },
  });

  const outcome = await processAccountDeletionRequest({ id: created.id, userId }, true);
  if (outcome.kind === "completed" || outcome.kind === "already_deleted") return { status: "deleted" };

  const refusal = adminRefusalFor(outcome);
  // A scheduled run may have picked up the same due request and completed it meanwhile.
  const current = await prisma.accountDeletionRequest.findUnique({
    where: { id: created.id },
    select: { status: true, metadata: true },
  });
  if (current?.status === "completed") return { status: "deleted" };
  if (outcome.kind === "blocked") {
    console.error(JSON.stringify({ event: "account_deletion.admin_failed", requestId: created.id, code: outcome.code }));
  }
  await prisma.accountDeletionRequest.updateMany({
    where: { id: created.id, status: { not: "completed" } },
    data: {
      status: "cancelled",
      cancelledAt: new Date(),
      metadata: {
        ...toRecord(current?.metadata),
        adminRefusal: {
          error: refusal.status,
          ...(refusal.status === "failed" ? { code: refusal.code } : {}),
          at: new Date().toISOString(),
        },
      } as any,
    },
  });
  return refusal;
}

export async function fetchAccountDeletionState(userId: string): Promise<AccountDeletionState> {
  await processDueAccountDeletionRequests(undefined, INLINE_PROCESSING);
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      planStatus: true,
      membershipActiveUntil: true,
      paypalSubscriptionId: true,
    },
  });
  if (!user) {
    throw new AppError(404, "not_found", "Account not found.");
  }
  const request = await latestDeletionRequest(userId);
  return serializeState(user, request);
}

export async function requestAccountDeletion(userId: string, reason?: string, force = false): Promise<AccountDeletionState> {
  await processDueAccountDeletionRequests(undefined, INLINE_PROCESSING);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: {
        planStatus: true,
        membershipActiveUntil: true,
        paypalSubscriptionId: true,
        email: true,
      },
    });
    if (!user) {
      throw new AppError(404, "not_found", "Account not found.");
    }

    const existing = await tx.accountDeletionRequest.findFirst({
      where: {
        userId,
        status: { in: ["pending", "in_progress"] },
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        status: true,
        force: true,
        requestedAt: true,
        executableAt: true,
        startedAt: true,
        completedAt: true,
        cancelledAt: true,
        blockedAt: true,
        metadata: true,
      },
    });
    await suppressEmailForDeletion(tx, user.email);
    if (existing) {
      return serializeState(user, existing);
    }

    const now = new Date();
    const graceAt = force ? now : new Date(now.getTime() + getGraceDays() * 24 * 60 * 60 * 1000);
    const membershipAccessEnd = resolveMembershipAccessEndDate(user);
    const executableAt = graceAt.getTime() > membershipAccessEnd.getTime() ? graceAt : membershipAccessEnd;

    const created = await tx.accountDeletionRequest.create({
      data: {
        userId,
        status: "pending",
        reason: reason?.trim().length ? reason.trim() : null,
        force,
        requestedAt: now,
        executableAt,
        metadata: {
          deletedIdentityHash: hashDeletedIdentity(user.email),
        },
      },
      select: {
        id: true,
        status: true,
        force: true,
        requestedAt: true,
        executableAt: true,
        startedAt: true,
        completedAt: true,
        cancelledAt: true,
        blockedAt: true,
        metadata: true,
      },
    });

    return serializeState(user, created);
  });
}

export async function cancelAccountDeletionRequest(userId: string): Promise<AccountDeletionState> {
  await processDueAccountDeletionRequests(undefined, INLINE_PROCESSING);
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      planStatus: true,
      membershipActiveUntil: true,
      paypalSubscriptionId: true,
    },
  });
  if (!user) {
    throw new AppError(404, "not_found", "Account not found.");
  }

  const pending = await prisma.accountDeletionRequest.findFirst({
    where: {
      userId,
      status: "pending",
    },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (!pending) {
    throw new AppError(409, "no_pending_request", "No pending deletion request to cancel.");
  }

  const updated = await prisma.accountDeletionRequest.update({
    where: { id: pending.id },
    data: {
      status: "cancelled",
      cancelledAt: new Date(),
    },
    select: {
      id: true,
      status: true,
      force: true,
      requestedAt: true,
      executableAt: true,
      startedAt: true,
      completedAt: true,
      cancelledAt: true,
      blockedAt: true,
      metadata: true,
    },
  });

  return serializeState(user, updated);
}

function buildExportPayload(input: {
  communicationPreferences: ReturnType<typeof serializeEmailPreference>;
  user: {
    id: string;
    email: string;
    createdAt: Date;
    verified: boolean;
    planStatus: string;
    membershipActiveUntil: Date | null;
    faceCheckStatus: string;
    faceCheckPassedAt: Date | null;
    faceCheckLastReason: string | null;
    faceDuplicateRiskScore: number | null;
    chemistryStatus: string;
    chemistryTags: string[];
    chemistryUpdatedAt: Date | null;
    chemistryConsentJson: unknown;
    chemistryInsightsJson: unknown;
    agentSuggestions: Array<{
      id: string;
      type: string;
      text: string;
      rationales: string[];
      trackingId: string;
      requiresConfirm: boolean;
      contextJson: unknown;
      copyVariantsVersion: string;
      createdAt: Date;
    }>;
    agentFeedback: Array<{
      id: string;
      suggestionId: string | null;
      trackingId: string;
      outcome: string;
      reason: string | null;
      createdAt: Date;
    }>;
    faceCheckAttempts: Array<{
      id: string;
      status: string;
      score: number | null;
      reasonCodes: string[];
      reviewToken: string | null;
      resultJson: unknown;
      mediaDeletedAt: Date | null;
      createdAt: Date;
      updatedAt: Date;
    }>;
    riskDecisions: Array<{
      id: string;
      action: string;
      decision: string;
      enforced: boolean;
      reasons: string[];
      remediationsJson: unknown;
      contextJson: unknown;
      thresholdVersion: string;
      cooldownSeconds: number | null;
      createdAt: Date;
    }>;
  };
  profile: {
    displayName: string;
    bio: string | null;
    birthdate: Date;
    photos: unknown;
  } | null;
  intakeDraft: {
    payload: unknown;
    currentStep: string;
    status: string;
    submittedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  } | null;
  valuesMap: unknown;
  preferences: unknown;
}) {
  return {
    generatedAt: new Date().toISOString(),
    communicationPreferences: input.communicationPreferences,
    user: {
      id: input.user.id,
      email: input.user.email,
      createdAt: input.user.createdAt.toISOString(),
      verified: input.user.verified,
      planStatus: input.user.planStatus,
      membershipActiveUntil: input.user.membershipActiveUntil?.toISOString() ?? null,
      faceCheckStatus: input.user.faceCheckStatus,
      faceCheckPassedAt: input.user.faceCheckPassedAt?.toISOString() ?? null,
      faceCheckLastReason: input.user.faceCheckLastReason ?? null,
      faceDuplicateRiskScore: input.user.faceDuplicateRiskScore ?? null,
      chemistryStatus: input.user.chemistryStatus,
      chemistryTags: input.user.chemistryTags,
      chemistryUpdatedAt: input.user.chemistryUpdatedAt?.toISOString() ?? null,
      chemistryConsentV2: input.user.chemistryConsentJson ?? null,
      chemistryInsightsV2: input.user.chemistryInsightsJson ?? null,
    },
    profile: input.profile
      ? {
          displayName: input.profile.displayName,
          bio: input.profile.bio,
          birthdate: input.profile.birthdate.toISOString().slice(0, 10),
          photos: Array.isArray(input.profile.photos) ? input.profile.photos : [],
        }
      : null,
    intakeDraft: input.intakeDraft
      ? {
          payload: input.intakeDraft.payload,
          currentStep: input.intakeDraft.currentStep,
          status: input.intakeDraft.status,
          submittedAt: input.intakeDraft.submittedAt?.toISOString() ?? null,
          createdAt: input.intakeDraft.createdAt.toISOString(),
          updatedAt: input.intakeDraft.updatedAt.toISOString(),
        }
      : null,
    valuesMap: input.valuesMap ?? null,
    preferences: input.preferences ?? null,
    agents: {
      concierge: {
        suggestions: input.user.agentSuggestions.map((suggestion) => ({
          id: suggestion.id,
          type: suggestion.type,
          text: suggestion.text,
          rationales: suggestion.rationales,
          trackingId: suggestion.trackingId,
          requiresConfirm: suggestion.requiresConfirm,
          context: suggestion.contextJson ?? null,
          copyVariantsVersion: suggestion.copyVariantsVersion,
          createdAt: suggestion.createdAt.toISOString(),
        })),
        feedback: input.user.agentFeedback.map((feedback) => ({
          id: feedback.id,
          suggestionId: feedback.suggestionId,
          trackingId: feedback.trackingId,
          outcome: feedback.outcome,
          reason: feedback.reason,
          createdAt: feedback.createdAt.toISOString(),
        })),
      },
      sentinel: {
        faceCheckAttempts: input.user.faceCheckAttempts.map((attempt) => ({
          id: attempt.id,
          status: attempt.status,
          score: attempt.score,
          reasonCodes: attempt.reasonCodes,
          reviewToken: attempt.reviewToken,
          result: attempt.resultJson ?? null,
          mediaDeletedAt: attempt.mediaDeletedAt?.toISOString() ?? null,
          createdAt: attempt.createdAt.toISOString(),
          updatedAt: attempt.updatedAt.toISOString(),
        })),
        riskDecisions: input.user.riskDecisions.map((decision) => ({
          id: decision.id,
          action: decision.action,
          decision: decision.decision,
          enforced: decision.enforced,
          reasons: decision.reasons,
          remediations: decision.remediationsJson ?? null,
          context: decision.contextJson ?? null,
          thresholdVersion: decision.thresholdVersion,
          cooldownSeconds: decision.cooldownSeconds,
          createdAt: decision.createdAt.toISOString(),
        })),
      },
    },
  };
}

export async function requestDataExport(userId: string): Promise<DataExportSummary> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      createdAt: true,
      verified: true,
      planStatus: true,
      membershipActiveUntil: true,
      faceCheckStatus: true,
      faceCheckPassedAt: true,
      faceCheckLastReason: true,
      faceDuplicateRiskScore: true,
      chemistryStatus: true,
      chemistryTags: true,
      chemistryUpdatedAt: true,
      chemistryConsentJson: true,
      chemistryInsightsJson: true,
      agentSuggestions: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          type: true,
          text: true,
          rationales: true,
          trackingId: true,
          requiresConfirm: true,
          contextJson: true,
          copyVariantsVersion: true,
          createdAt: true,
        },
      },
      agentFeedback: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          suggestionId: true,
          trackingId: true,
          outcome: true,
          reason: true,
          createdAt: true,
        },
      },
      faceCheckAttempts: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          status: true,
          score: true,
          reasonCodes: true,
          reviewToken: true,
          resultJson: true,
          mediaDeletedAt: true,
          createdAt: true,
          updatedAt: true,
        },
      },
      riskDecisions: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          action: true,
          decision: true,
          enforced: true,
          reasons: true,
          remediationsJson: true,
          contextJson: true,
          thresholdVersion: true,
          cooldownSeconds: true,
          createdAt: true,
        },
      },
      profile: {
        select: {
          displayName: true,
          bio: true,
          birthdate: true,
          photos: true,
        },
      },
      intakeDraft: {
        select: {
          payload: true,
          currentStep: true,
          status: true,
          submittedAt: true,
          createdAt: true,
          updatedAt: true,
        },
      },
      valuesMap: {
        select: {
          map: true,
        },
      },
      preferences: {
        select: {
          ageMin: true,
          ageMax: true,
          maxDistanceKm: true,
          dealbreakers: true,
        },
      },
    },
  });
  if (!user) {
    throw new AppError(404, "not_found", "Account not found.");
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + getExportTtlDays() * 24 * 60 * 60 * 1000);
  const downloadToken = randomBytes(24).toString("hex");
  const sections = await loadAccountExportSections(prisma, { userId, email: user.email });
  const basePayload = buildExportPayload({
    communicationPreferences: serializeEmailPreference(await ensureEmailPreference(user.email)),
    user,
    profile: user.profile,
    intakeDraft: user.intakeDraft,
    valuesMap: user.valuesMap?.map ?? null,
    preferences: user.preferences
      ? {
          ageMin: user.preferences.ageMin,
          ageMax: user.preferences.ageMax,
          maxDistanceKm: user.preferences.maxDistanceKm,
          dealbreakers: user.preferences.dealbreakers,
        }
      : null,
  });
  // Existing keys win so the added sections can never rename or replace them.
  const payload = { ...sections, ...basePayload };

  const credentials = await prisma.credentialClaim.findMany({ where: { userId }, select: { id: true, type: true, label: true, domain: true, licenseState: true, licenseNumber: true, status: true, method: true, verificationEmail: true, verificationEmailSentAt: true, verifiedAt: true, createdAt: true, updatedAt: true } });
  const memberBlocks = await prisma.memberBlock.findMany({ where: { blockerId: userId }, select: { blockedId: true, createdAt: true } });
  const nativeSessions = await prisma.nativeSession.findMany({ where: { userId }, select: { id: true, createdAt: true, expiresAt: true, revokedAt: true } });
  const mobileDevices = await prisma.mobileDevice.findMany({ where: { userId }, select: { id: true, environment: true, enabled: true, updatedAt: true } });
  const notificationPreferences = await prisma.notificationPreference.findUnique({ where: { userId } });
  const matchReadStates = await prisma.matchReadState.findMany({ where: { userId } });
  const mobileDeliveries = await prisma.mobileDelivery.findMany({ where: { event: { userId } }, select: { id: true, status: true, attempts: true, deliveredAt: true, lastErrorCode: true } });
  const mobileEvents = await prisma.mobileEvent.findMany({ where: { userId }, select: { id: true, kind: true, matchId: true, createdAt: true } });
  const job = await prisma.accountDataExportJob.create({
    data: {
      userId,
      status: "ready",
      requestedAt: now,
      expiresAt,
      downloadToken,
      payload: { ...payload,
        credentials: credentials.map(claim => ({ ...claim, verificationEmailSentAt: claim.verificationEmailSentAt?.toISOString() ?? null, verifiedAt: claim.verifiedAt?.toISOString() ?? null, createdAt: claim.createdAt.toISOString(), updatedAt: claim.updatedAt.toISOString() })),
        mobileDeliveries: mobileDeliveries.map(delivery => ({ ...delivery, deliveredAt: delivery.deliveredAt?.toISOString() ?? null })),
        mobileDevices: mobileDevices.map(device => ({ ...device, updatedAt: device.updatedAt.toISOString() })),
        notificationPreferences,
        matchReadStates: matchReadStates.map(state => ({ ...state, readThroughAt: state.readThroughAt.toISOString() })),
        mobileEvents: mobileEvents.map(event => ({ ...event, id: event.id.toString(), createdAt: event.createdAt.toISOString() })),
        nativeSessions: nativeSessions.map(session => ({ ...session, createdAt: session.createdAt.toISOString(), expiresAt: session.expiresAt.toISOString(), revokedAt: session.revokedAt?.toISOString() ?? null })),
        memberBlocks: memberBlocks.map(block => ({ ...block, createdAt: block.createdAt.toISOString() })),
      } as any,
    },
    select: {
      id: true,
      status: true,
      expiresAt: true,
      downloadToken: true,
    },
  });

  return {
    jobId: job.id,
    status: job.status,
    expiresAt: job.expiresAt.toISOString(),
    downloadToken: job.downloadToken,
  };
}

export async function fetchLatestDataExportStatus(userId: string): Promise<DataExportSummary | null> {
  const latest = await prisma.accountDataExportJob.findFirst({
    where: { userId },
    orderBy: { requestedAt: "desc" },
    select: {
      id: true,
      status: true,
      expiresAt: true,
      downloadToken: true,
    },
  });
  if (!latest) {
    return null;
  }
  const isExpired = latest.expiresAt.getTime() <= Date.now();
  if (isExpired && latest.status !== "expired") {
    await prisma.accountDataExportJob.update({
      where: { id: latest.id },
      data: {
        status: "expired",
        payload: buildExpiredExportPayload(null) as any,
      },
    });
  }
  return {
    jobId: latest.id,
    status: isExpired ? "expired" : latest.status,
    expiresAt: latest.expiresAt.toISOString(),
    downloadToken: isExpired ? null : latest.downloadToken,
  };
}

export async function fetchExportDownloadPayload(userId: string, token: string): Promise<{ fileName: string; payload: string } | null> {
  const job = await prisma.accountDataExportJob.findUnique({
    where: { downloadToken: token },
    select: {
      userId: true,
      status: true,
      expiresAt: true,
      payload: true,
    },
  });
  if (!job || job.userId !== userId) {
    return null;
  }
  if (job.status !== "ready" || job.expiresAt.getTime() <= Date.now()) {
    return null;
  }
  return {
    fileName: `verami-account-export-${job.userId}.json`,
    payload: JSON.stringify(job.payload ?? {}, null, 2),
  };
}
