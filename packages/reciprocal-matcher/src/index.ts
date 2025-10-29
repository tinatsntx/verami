import { ReciprocalMemoryStore } from "./store";
import {
  CandidateInput,
  UserTraits,
  buildCandidateVector,
  buildUserVector,
  cosineSimilarity
} from "./retrieval";
import { scoreReciprocalInternal, ScoreOut } from "./rerank";

export type { CandidateInput, UserTraits, ScoreOut };
export { ReciprocalMemoryStore };

export function scoreReciprocal(
  userTraits: UserTraits,
  candidate: { id: string; profileText: string; metadata: Record<string, unknown> }
): ScoreOut {
  return scoreReciprocalInternal(userTraits, candidate);
}

export function topN(
  userTraits: UserTraits,
  candidates: Array<{ id: string; profileText: string; metadata: Record<string, unknown> }>,
  N: number
): Array<{ id: string; score: ScoreOut }> {
  const normalizedN = Math.max(0, Math.min(N, candidates.length));
  const scored = candidates.map((candidate) => ({
    id: candidate.id,
    candidate,
    score: scoreReciprocalInternal(userTraits, candidate)
  }));

  scored.sort((a, b) => {
    if (b.score.reciprocal !== a.score.reciprocal) {
      return b.score.reciprocal - a.score.reciprocal;
    }
    return a.id.localeCompare(b.id);
  });

  return scored.slice(0, normalizedN).map((entry) => ({ id: entry.id, score: entry.score }));
}

// Optional helper for index builders
export function embedCandidate(candidate: CandidateInput) {
  return buildCandidateVector(candidate);
}

export function embedUser(traits: UserTraits) {
  return buildUserVector(traits);
}

export function similarity(traits: UserTraits, candidate: CandidateInput): number {
  return cosineSimilarity(buildUserVector(traits), buildCandidateVector(candidate));
}
