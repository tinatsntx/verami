import type { Prisma } from "../prismaClient";

import { prisma } from "../db/prisma";
import {
  SOLICITATION_THROTTLE_THRESHOLD,
  SOLICITATION_WARN_THRESHOLD,
  type SolicitationScore
} from "../policy/solicitationScore";

const STRIKE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const DEFAULT_COOLDOWN_SECONDS = 24 * 60 * 60;
const DEFAULT_COOLDOWN_THRESHOLD = 2;

type SolicitationUserState = {
  solicitationStrikes?: number | null;
  lastSolicitationAt?: Date | null;
};

function readInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function solicitationCooldownSeconds(): number {
  return readInt(process.env.JOB_SOLICITATION_COOLDOWN_SECONDS, DEFAULT_COOLDOWN_SECONDS);
}

export function solicitationCooldownThreshold(): number {
  return Math.max(
    DEFAULT_COOLDOWN_THRESHOLD,
    readInt(process.env.JOB_SOLICITATION_COOLDOWN_THRESHOLD, DEFAULT_COOLDOWN_THRESHOLD)
  );
}

export function getSolicitationCooldown(user: SolicitationUserState): {
  blocked: boolean;
  retryAfterSeconds: number;
} {
  if (!user.lastSolicitationAt) {
    return { blocked: false, retryAfterSeconds: 0 };
  }
  const strikes = user.solicitationStrikes ?? 0;
  if (strikes < solicitationCooldownThreshold()) {
    return { blocked: false, retryAfterSeconds: 0 };
  }
  const windowSeconds = solicitationCooldownSeconds();
  const elapsedMs = Date.now() - user.lastSolicitationAt.getTime();
  const windowMs = windowSeconds * 1000;
  if (elapsedMs >= windowMs) {
    return { blocked: false, retryAfterSeconds: 0 };
  }
  const retryAfterSeconds = Math.max(1, Math.ceil((windowMs - elapsedMs) / 1000));
  return { blocked: true, retryAfterSeconds };
}

export function shouldWarn(score: number): boolean {
  return score >= SOLICITATION_WARN_THRESHOLD && score < SOLICITATION_THROTTLE_THRESHOLD;
}

export function shouldThrottle(score: number): boolean {
  return score >= SOLICITATION_THROTTLE_THRESHOLD;
}

export async function recordModerationSignal(params: {
  userId: string;
  kind: string;
  score: number;
  reasons: string[];
  context: Prisma.InputJsonValue;
}): Promise<{ id: string }> {
  const record = await prisma.moderationSignal.create({
    data: {
      userId: params.userId,
      kind: params.kind,
      score: params.score,
      reasons: params.reasons,
      context: params.context
    },
    select: { id: true }
  });
  return { id: record.id };
}

export async function applySolicitationStrike(params: {
  userId: string;
  state: SolicitationUserState;
  now?: Date;
}): Promise<{
  strikes: number;
  lastSolicitationAt: Date;
  repeatedHigh: boolean;
  cooldown: { blocked: boolean; retryAfterSeconds: number };
}> {
  const now = params.now ?? new Date();
  const last = params.state.lastSolicitationAt ?? null;
  const withinWindow = last ? now.getTime() - last.getTime() <= STRIKE_WINDOW_MS : false;
  const currentStrikes = params.state.solicitationStrikes ?? 0;
  const nextStrikes = (withinWindow ? currentStrikes : 0) + 1;

  await prisma.user.update({
    where: { id: params.userId },
    data: {
      solicitationStrikes: nextStrikes,
      lastSolicitationAt: now
    }
  });

  const repeatedHigh = nextStrikes >= solicitationCooldownThreshold();
  const cooldown = repeatedHigh
    ? getSolicitationCooldown({ solicitationStrikes: nextStrikes, lastSolicitationAt: now })
    : { blocked: false, retryAfterSeconds: 0 };

  return {
    strikes: nextStrikes,
    lastSolicitationAt: now,
    repeatedHigh,
    cooldown
  };
}

export async function applyVisibilityThrottle(userId: string): Promise<void> {
  await prisma.profile.updateMany({
    where: { userId, visibility: { not: "limited" } },
    data: { visibility: "limited" }
  });
}

export function buildSolicitationContext(params: {
  source: "profile" | "message";
  score: SolicitationScore;
  domains: string[];
  messageCount: number;
  containsLinks: boolean;
}): Prisma.InputJsonValue {
  return {
    source: params.source,
    matchedDomains: params.score.matchedDomains,
    domainCount: params.domains.length,
    domains: params.domains.slice(0, 5),
    messageCount: params.messageCount,
    containsLinks: params.containsLinks
  };
}
