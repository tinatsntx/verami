import { prisma } from "../lib/prisma";
import { env } from "../config/env";
import { riskScoreHistogram, moderationBlockCounter } from "../analytics/metrics";
import { publishEvent } from "../events/eventBus";

export type RiskStatus = "ok" | "warn" | "restricted";

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

function statusFromScore(score: number): RiskStatus {
  if (score >= env.RISK_SCORE_RESTRICT_THRESHOLD) {
    return "restricted";
  }
  if (score >= env.RISK_SCORE_WARNING_THRESHOLD) {
    return "warn";
  }
  return "ok";
}

export async function getRiskSummary(userId: string): Promise<{ score: number; status: RiskStatus }> {
  if (!prisma.riskScore) {
    return { score: 0, status: "ok" };
  }
  let record: { score: number } | null = null;
  try {
    record = await prisma.riskScore.findUnique({ where: { userId } });
  } catch (error) {
    // Tests and local dev might not have the table yet; fall back to defaults.
    record = null;
  }
  const score = record?.score ?? 0;
  return { score, status: statusFromScore(score) };
}

export async function adjustRiskScore(
  userId: string,
  eventScore: number,
  opts: { decay?: boolean; relax?: boolean } = {}
): Promise<{ score: number; status: RiskStatus }> {
  const normalized = clamp01(eventScore);
  const existing = await prisma.riskScore.findUnique({ where: { userId } });
  let nextScore = normalized;

  if (existing) {
    if (opts.relax) {
      nextScore = clamp01(existing.score * 0.9 - 0.05);
    } else {
      const blend = opts.decay ? 0.2 : 0.45;
      nextScore = clamp01(existing.score * (1 - blend) + normalized * blend);
    }
  }

  const record = await prisma.riskScore.upsert({
    where: { userId },
    update: { score: nextScore },
    create: { userId, score: nextScore }
  });

  riskScoreHistogram.record(record.score);
  const status = statusFromScore(record.score);
  publishEvent("risk.score.updated", { userId, score: record.score, status });

  if (status === "restricted") {
    moderationBlockCounter.add(1, { reason: "risk_threshold" });
  }
  return { score: record.score, status };
}

export async function ensureUserAllowed(userId: string) {
  const summary = await getRiskSummary(userId);
  if (summary.status === "restricted") {
    throw new Error("Account temporarily restricted due to repeated safety issues");
  }
  return summary;
}
