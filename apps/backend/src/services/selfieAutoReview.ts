import { prisma } from "../db/prisma";
import { isVpnLikely, normalizeRiskFlags, requiresStepUp, scoreLaunchRisk } from "./launchRisk";
import { emitUserVerificationUpdated } from "./domainEvents";
import { downloadSelfieBytes } from "./selfieStorage.js";
import { verifySelfie } from "./selfieVerification.js";
import { maybeHandleAcceptedUser } from "./referralProgram";

type ReviewJob = {
  userId: string;
  selfieKey: string;
  requestId?: string;
};

const CONCURRENCY = parseConcurrency(process.env.SELFIE_AUTO_VERIFY_CONCURRENCY, 2);
const queue: ReviewJob[] = [];
let running = 0;
let drainScheduled = false;

export function enqueueSelfieAutoReview(job: ReviewJob): void {
  queue.push(job);
  scheduleDrain();
}

function scheduleDrain() {
  if (drainScheduled) return;
  drainScheduled = true;
  setImmediate(() => {
    drainScheduled = false;
    void drain();
  });
}

async function drain(): Promise<void> {
  while (running < CONCURRENCY && queue.length > 0) {
    const job = queue.shift();
    if (!job) break;
    running += 1;
    void processJob(job)
      .catch((error) => {
        logError("selfie_auto_review_failed", { ...job, error });
      })
      .finally(() => {
        running -= 1;
        scheduleDrain();
      });
  }
}

async function processJob(job: ReviewJob): Promise<void> {
  const { userId, selfieKey, requestId } = job;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { selfieStatus: true, selfieUrl: true, launchRiskFlags: true },
  });

  if (!user) {
    logInfo("selfie_auto_review_skip", { userId, selfieKey, requestId, reason: "user_not_found" });
    return;
  }

  const riskFlags = normalizeRiskFlags(user.launchRiskFlags);
  const riskScore = scoreLaunchRisk(riskFlags);
  const stepUpRequired = requiresStepUp(riskFlags, riskScore);

  // Preserve manual overrides and avoid stale updates.
  if (user.selfieStatus !== "pending") {
    logInfo("selfie_auto_review_skip", { userId, selfieKey, requestId, reason: "status_not_pending", status: user.selfieStatus });
    return;
  }
  if (user.selfieUrl !== selfieKey) {
    logInfo("selfie_auto_review_skip", { userId, selfieKey, requestId, reason: "stale_selfie_key" });
    return;
  }

  const bytes = await downloadSelfieBytes(selfieKey);
  const result = await verifySelfie({ image: bytes });

  const nextStatus =
    result.decision === "approve"
      ? "approved"
      : result.decision === "reject"
        ? "rejected"
        : "needs_manual_review";

  const updated = await prisma.$transaction(async (tx) => {
    const resultCount = await tx.user.updateMany({
      where: { id: userId, selfieStatus: "pending", selfieUrl: selfieKey },
      data: {
        selfieStatus: nextStatus,
        selfieReviewReason: result.reason,
        selfieLastCheckedAt: new Date(),
      },
    });

    if (resultCount.count > 0) {
      await emitUserVerificationUpdated(tx, {
        userId,
        selfieStatus: nextStatus,
        previous: { selfieStatus: "pending" },
        source: "selfie_auto",
      });
    }

    return resultCount;
  });

  if (updated.count === 0) {
    logInfo("selfie_auto_review_skip", { userId, selfieKey, requestId, reason: "stale_or_manual_override" });
    return;
  }

  if (nextStatus === "approved") {
    await maybeHandleAcceptedUser(userId);
    if (stepUpRequired) {
      logInfo("launch.step_up.completed", {
        userId,
        selfieKey,
        requestId,
        riskFlags,
        riskScore,
        vpnLikely: isVpnLikely(riskFlags),
      });
    }
  }

  logInfo("selfie_auto_reviewed", {
    userId,
    selfieKey,
    requestId,
    decision: result.decision,
    status: nextStatus,
    reason: result.reason,
    metrics: result.metrics ?? null,
  });
}

function logInfo(msg: string, meta: Record<string, unknown>) {
  console.log(JSON.stringify({ level: "info", msg, ...meta }));
}

function logError(msg: string, meta: Record<string, unknown>) {
  const sanitized = {
    ...meta,
    error: (meta as any).error?.message || String((meta as any).error),
  };
  console.log(JSON.stringify({ level: "error", msg, ...sanitized }));
}

function parseConcurrency(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.min(10, parsed);
}
