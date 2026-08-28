import { processFaceCheckAttempt } from "./faceCheck";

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
