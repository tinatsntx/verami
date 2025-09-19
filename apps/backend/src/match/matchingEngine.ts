import { buildExplanations } from "./explanations";

export type CandidateSnapshot = {
  id: string;
  name: string;
  age?: number | null;
  pronouns?: string | null;
  city?: string | null;
  neighborhood?: string | null;
  occupation?: string | null;
  tagline?: string | null;
  about?: string | null;
  values: string[];
  dealbreakers: string[];
  interests: string[];
  lifestyle?: {
    smoking?: "yes" | "no" | "sometimes" | null;
    drinking?: "yes" | "no" | "sometimes" | null;
    wantsKids?: "yes" | "no" | "open" | null;
  } | null;
  readyFor?: string[] | null;
};

export type MatchContext = {
  intent?: "casual" | "long_term" | "exploring" | null;
  dealbreakers?: string[];
  ageRange?: { min?: number | null; max?: number | null };
  maxDistanceKm?: number | null;
  lifestyle?: {
    smoking?: "yes" | "no" | "sometimes" | null;
    drinking?: "yes" | "no" | "sometimes" | null;
    wantsKids?: "yes" | "no" | "open" | null;
  };
  values?: string[];
  interests?: string[];
};

export type MatchScore = {
  candidate: CandidateSnapshot;
  score: number;
  reasons: string[];
  conflicts: string[];
};

function applyAgeFilter(candidate: CandidateSnapshot, ctx: MatchContext): boolean {
  if (!ctx.ageRange || !candidate.age) return true;
  const { min, max } = ctx.ageRange;
  if (typeof min === "number" && candidate.age < min) return false;
  if (typeof max === "number" && candidate.age > max) return false;
  return true;
}

export function scoreCandidate(candidate: CandidateSnapshot, ctx: MatchContext): MatchScore {
  let score = 0;
  const reasons: string[] = [];
  const conflicts: string[] = [];

  if (!applyAgeFilter(candidate, ctx)) {
    score -= 10;
    conflicts.push("Outside requested age range");
  }

  if (ctx.intent && candidate.values.includes(ctx.intent)) {
    score += 3;
    reasons.push(`Shares intent: ${ctx.intent}`);
  }

  if (ctx.values?.length) {
    const overlap = candidate.values.filter((value) => ctx.values!.includes(value));
    if (overlap.length) {
      score += overlap.length * 2;
      reasons.push(`Shared values: ${overlap.join(", ")}`);
    }
  }

  if (ctx.interests?.length) {
    const interestOverlap = candidate.interests.filter((interest) => ctx.interests!.includes(interest));
    if (interestOverlap.length) {
      score += interestOverlap.length;
      reasons.push(`Common interests: ${interestOverlap.join(", ")}`);
    }
  }

  const lifestyle = candidate.lifestyle || {};
  if (ctx.lifestyle?.smoking === "no" && lifestyle.smoking && lifestyle.smoking !== "no") {
    score -= 5;
    conflicts.push("Smoking preference mismatch");
  }

  if (ctx.lifestyle?.drinking === "no" && lifestyle.drinking && lifestyle.drinking !== "no") {
    conflicts.push("Drinking preference mismatch");
  }

  if (ctx.lifestyle?.wantsKids === "yes" && lifestyle.wantsKids && lifestyle.wantsKids !== "yes") {
    conflicts.push("Kid timeline differs");
  }

  if (ctx.dealbreakers?.length) {
    const triggered = ctx.dealbreakers.filter((breaker) => candidate.dealbreakers.includes(breaker));
    if (triggered.length) {
      score -= triggered.length * 4;
      conflicts.push(`Dealbreakers hit: ${triggered.join(", ")}`);
    }
  }

  const explanation = buildExplanations(candidate, ctx, reasons, conflicts);

  return { candidate, score, reasons: explanation.reasons, conflicts: explanation.conflicts };
}

export function rankCandidates(
  candidates: CandidateSnapshot[],
  ctx: MatchContext,
  limit = 3,
): MatchScore[] {
  return candidates
    .map((candidate) => scoreCandidate(candidate, ctx))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((result, index) => ({
      ...result,
      score: Math.max(result.score, 0) + (limit - index) * 0.1,
    }));
}