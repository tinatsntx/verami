import { faceCheckEnabled, processFaceCheckAttempt } from "./faceCheck";
import { prisma } from "../db/prisma";

type FaceCheckJob = {
  attemptId: string;
  enqueuedAt: number;
};

const queue: FaceCheckJob[] = [];
const queuedOrRunningAttemptIds = new Set<string>();
let running = 0;
let drainScheduled = false;

function parseConcurrency(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.min(8, parsed);
}

const CONCURRENCY = parseConcurrency(process.env.FACE_CHECK_CONCURRENCY, 2);

type FaceCheckRecoveryDb = {
  faceCheckAttempt: {
    findMany: (args: Record<string, unknown>) => Promise<Array<{ id: string; updatedAt: Date }>>;
    updateMany: (args: Record<string, unknown>) => Promise<{ count: number }>;
  };
};

function parseBoundedMs(value: string | undefined, fallback: number, minimum: number, maximum: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(maximum, Math.max(minimum, parsed));
}

function logInfo(message: string, meta: Record<string, unknown>) {
  console.info(JSON.stringify({ level: "info", msg: message, ...meta }));
}

function logError(message: string, meta: Record<string, unknown>) {
  const formatted = {
    ...meta,
    error: (meta.error as any)?.message ?? String(meta.error),
  };
  console.error(JSON.stringify({ level: "error", msg: message, ...formatted }));
}

function scheduleDrain() {
  if (drainScheduled) {
    return;
  }
  drainScheduled = true;
  setImmediate(() => {
    drainScheduled = false;
    void drainQueue();
  });
}

async function drainQueue(): Promise<void> {
  while (running < CONCURRENCY && queue.length > 0) {
    const job = queue.shift();
    if (!job) {
      return;
    }
    running += 1;
    void processFaceCheckAttempt(job.attemptId)
      .then((result) => {
        logInfo("facecheck_processed", {
          attemptId: job.attemptId,
          status: result.status,
          reasonCodes: result.reasonCodes,
          waitMs: Date.now() - job.enqueuedAt,
        });
      })
      .catch((error) => {
        logError("facecheck_processing_failed", {
          attemptId: job.attemptId,
          error,
        });
      })
      .finally(() => {
        queuedOrRunningAttemptIds.delete(job.attemptId);
        running -= 1;
        scheduleDrain();
      });
  }
}

export function enqueueFaceCheckAttempt(attemptId: string): boolean {
  if (queuedOrRunningAttemptIds.has(attemptId)) {
    return false;
  }
  queuedOrRunningAttemptIds.add(attemptId);
  queue.push({
    attemptId,
    enqueuedAt: Date.now(),
  });
  scheduleDrain();
  return true;
}

export async function recoverInterruptedFaceCheckAttempts(options: {
  db?: FaceCheckRecoveryDb;
  now?: Date;
  staleAfterMs?: number;
  limit?: number;
  enqueue?: (attemptId: string) => boolean;
} = {}): Promise<number> {
  const db = options.db ?? (prisma as unknown as FaceCheckRecoveryDb);
  const now = options.now ?? new Date();
  const staleAfterMs = options.staleAfterMs
    ?? parseBoundedMs(process.env.FACE_CHECK_RECOVERY_STALE_MS, 120_000, 30_000, 30 * 60_000);
  const limit = Math.min(500, Math.max(1, options.limit ?? 100));
  const enqueue = options.enqueue ?? enqueueFaceCheckAttempt;
  const staleBefore = new Date(now.getTime() - staleAfterMs);
  const candidates = await db.faceCheckAttempt.findMany({
    where: {
      status: "processing",
      updatedAt: { lte: staleBefore },
    },
    orderBy: { updatedAt: "asc" },
    take: limit,
    select: { id: true, updatedAt: true },
  });

  let recovered = 0;
  for (const candidate of candidates) {
    const claimed = await db.faceCheckAttempt.updateMany({
      where: {
        id: candidate.id,
        status: "processing",
        updatedAt: candidate.updatedAt,
      },
      data: { processingError: null },
    });
    if (claimed.count === 1 && enqueue(candidate.id)) {
      recovered += 1;
    }
  }
  return recovered;
}

export function startFaceCheckQueueRecovery(): { stop: () => void } {
  if (!faceCheckEnabled()) {
    logInfo("facecheck_recovery_disabled", {});
    return { stop: () => undefined };
  }
  const intervalMs = parseBoundedMs(
    process.env.FACE_CHECK_RECOVERY_INTERVAL_MS,
    60_000,
    10_000,
    10 * 60_000,
  );
  let inFlight = false;
  const tick = async () => {
    if (inFlight) return;
    inFlight = true;
    try {
      const recovered = await recoverInterruptedFaceCheckAttempts();
      if (recovered > 0) {
        logInfo("facecheck_recovered", { recovered });
      }
    } catch (error) {
      logError("facecheck_recovery_failed", { error });
    } finally {
      inFlight = false;
    }
  };

  void tick();
  const timer = setInterval(tick, intervalMs);
  return { stop: () => clearInterval(timer) };
}
