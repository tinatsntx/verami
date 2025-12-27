import { prisma } from '../lib/prisma';
import { verifySelfie } from './selfieVerification';

type ReviewJob = {
  userId: string;
  token: string;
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
        logError('selfie_auto_review_failed', { ...job, error });
      })
      .finally(() => {
        running -= 1;
        scheduleDrain();
      });
  }
}

async function processJob(job: ReviewJob): Promise<void> {
  const { userId, token, requestId } = job;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { selfieStatus: true }
  });

  if (!user) {
    logInfo('selfie_auto_review_skip', { userId, token, requestId, reason: 'user_not_found' });
    return;
  }

  if (user.selfieStatus !== 'PENDING') {
    logInfo('selfie_auto_review_skip', {
      userId,
      token,
      requestId,
      reason: 'status_not_pending',
      status: user.selfieStatus
    });
    return;
  }

  const session = await prisma.selfieVerificationSession.findUnique({
    where: { token }
  });

  if (!session || session.userId !== userId) {
    logInfo('selfie_auto_review_skip', { userId, token, requestId, reason: 'session_not_found' });
    return;
  }

  if (session.status !== 'COMPLETED' || !session.selfieData) {
    logInfo('selfie_auto_review_skip', { userId, token, requestId, reason: 'session_incomplete' });
    return;
  }

  const bytes = Buffer.isBuffer(session.selfieData)
    ? session.selfieData
    : Buffer.from(session.selfieData);
  const result = await verifySelfie({ image: bytes });

  const nextStatus =
    result.decision === 'approve'
      ? 'APPROVED'
      : result.decision === 'reject'
        ? 'REJECTED'
        : 'PENDING';

  const updated = await prisma.user.updateMany({
    where: { id: userId, selfieStatus: 'PENDING' },
    data: {
      selfieStatus: nextStatus,
      selfieReviewReason: result.reason
    }
  });

  if (updated.count === 0) {
    logInfo('selfie_auto_review_skip', { userId, token, requestId, reason: 'stale_or_manual_override' });
    return;
  }

  logInfo('selfie_auto_reviewed', {
    userId,
    token,
    requestId,
    decision: result.decision,
    status: nextStatus,
    reason: result.reason,
    metrics: result.metrics ?? null
  });
}

function logInfo(msg: string, meta: Record<string, unknown>) {
  console.log(JSON.stringify({ level: 'info', msg, ...meta }));
}

function logError(msg: string, meta: Record<string, unknown>) {
  const sanitized = {
    ...meta,
    error: (meta as any).error?.message || String((meta as any).error)
  };
  console.log(JSON.stringify({ level: 'error', msg, ...sanitized }));
}

function parseConcurrency(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.min(10, parsed);
}
