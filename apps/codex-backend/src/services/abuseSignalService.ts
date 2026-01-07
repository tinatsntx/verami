import { prisma } from '../lib/prisma';

const WINDOW_SECONDS = 24 * 60 * 60;

function readInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function abuseGuardrailsEnabled(): boolean {
  const raw = process.env.ABUSE_GUARDRAILS_ENABLED;
  return raw === '1' || raw === 'true';
}

export function jobSolicitationThreshold(): number {
  return readInt(process.env.JOB_SOLICITATION_COOLDOWN_THRESHOLD, 3);
}

export function jobSolicitationWindowSeconds(): number {
  return readInt(process.env.JOB_SOLICITATION_COOLDOWN_SECONDS, WINDOW_SECONDS);
}

export async function recordJobSolicitationSignal(params: {
  userId: string;
  score: number;
  reasons: string[];
}): Promise<void> {
  await prisma.abuseSignal.create({
    data: {
      userId: params.userId,
      type: 'job_solicitation',
      metadata: {
        score: params.score,
        reasons: params.reasons
      }
    }
  });
}

export async function getJobSolicitationCooldown(userId: string): Promise<{
  blocked: boolean;
  count: number;
  retryAfterSeconds: number;
}> {
  const windowSeconds = jobSolicitationWindowSeconds();
  const threshold = jobSolicitationThreshold();
  const windowStart = new Date(Date.now() - windowSeconds * 1000);

  const signals = await prisma.abuseSignal.findMany({
    where: {
      userId,
      type: 'job_solicitation',
      createdAt: { gte: windowStart }
    },
    orderBy: { createdAt: 'asc' },
    select: { createdAt: true }
  });

  const count = signals.length;
  if (count < threshold) {
    return { blocked: false, count, retryAfterSeconds: 0 };
  }

  const index = Math.max(0, count - threshold);
  const expiryAt = new Date(signals[index].createdAt.getTime() + windowSeconds * 1000);
  const retryAfterSeconds = Math.max(1, Math.ceil((expiryAt.getTime() - Date.now()) / 1000));

  return { blocked: true, count, retryAfterSeconds };
}
