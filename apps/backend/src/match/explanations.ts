import type { MatchAnalysis, MatchContext } from "./matchingEngine";

export type ExplanationResult = {
  reasons: string[];
  conflicts: string[];
};

const MAX_REASONS = 3;
const MAX_CONFLICTS = 3;

export function buildExplanations(analysis: MatchAnalysis, context: MatchContext): ExplanationResult {
  const { candidate, features } = analysis;
  const reasons: string[] = [];
  const conflicts: string[] = [];

  if (features.interestOverlap.length) {
    const items = features.interestOverlap.slice(0, 3).join(", ");
    reasons.push(`Shared interests: ${items}.`);
  }

  if (features.availabilityOverlap.length && reasons.length < MAX_REASONS) {
    const items = features.availabilityOverlap.slice(0, 3).join(", ");
    reasons.push(`Similar availability: ${items}.`);
  }

  if (features.lifestyleAlignment.length && reasons.length < MAX_REASONS) {
    reasons.push(features.lifestyleAlignment[0]);
  }

  if (features.politicsAlignment.length && reasons.length < MAX_REASONS) {
    reasons.push(features.politicsAlignment[0]);
  }

  if (candidate.city && reasons.length < MAX_REASONS) {
    reasons.push(`${candidate.displayName ?? "This match"} is based in ${candidate.city}.`);
  }

  if (features.lifestyleDifferences.length) {
    conflicts.push(...features.lifestyleDifferences.slice(0, MAX_CONFLICTS));
  }

  if (features.politicsDifferences.length && conflicts.length < MAX_CONFLICTS) {
    conflicts.push(...features.politicsDifferences.slice(0, MAX_CONFLICTS - conflicts.length));
  }

  if (!features.interestOverlap.length && (context.interests?.length ?? 0) > 0 && conflicts.length < MAX_CONFLICTS) {
    conflicts.push("No overlapping interests captured yet.");
  }

  if (!features.availabilityOverlap.length && (context.availability?.length ?? 0) > 0 && conflicts.length < MAX_CONFLICTS) {
    conflicts.push("Schedules do not overlap in the stored data.");
  }

  if (!conflicts.length) {
    conflicts.push("No major conflicts identified from stored fields.");
  }

  return {
    reasons: reasons.slice(0, MAX_REASONS),
    conflicts: conflicts.slice(0, MAX_CONFLICTS),
  };
}
