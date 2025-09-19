import type { CandidateSnapshot, MatchContext } from "./matchingEngine";

export type ExplanationResult = {
  reasons: string[];
  conflicts: string[];
};

const MAX_REASONS = 3;
const MAX_CONFLICTS = 3;

export function buildExplanations(
  candidate: CandidateSnapshot,
  ctx: MatchContext,
  reasonsSeed: string[] = [],
  conflictsSeed: string[] = [],
): ExplanationResult {
  const reasons = [...new Set(reasonsSeed)].filter(Boolean);
  const conflicts = [...new Set(conflictsSeed)].filter(Boolean);

  if (reasons.length < MAX_REASONS && candidate.city) {
    reasons.push(`${candidate.name.split(" ")[0]} is based in ${candidate.city}.`);
  }

  if (ctx.intent && reasons.length < MAX_REASONS) {
    if (candidate.values.includes(ctx.intent)) {
      reasons.push(`Intent aligned on ${ctx.intent}.`);
    } else {
      reasons.push(`Open to ${ctx.intent}, complementary intent.`);
    }
  }

  if (candidate.readyFor?.length && reasons.length < MAX_REASONS) {
    reasons.push(`Ready for ${candidate.readyFor.slice(0, 2).join(", ")}.`);
  }

  if (conflicts.length === 0) {
    conflicts.push("No major friction detected from stored fields.");
  }

  return {
    reasons: reasons.slice(0, MAX_REASONS),
    conflicts: conflicts.slice(0, MAX_CONFLICTS),
  };
}