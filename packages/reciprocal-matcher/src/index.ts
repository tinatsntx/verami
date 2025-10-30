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

export interface CandidateProfile {
  id: string;
  profileText: string;
  metadata: Record<string, unknown>;
  stats?: Record<string, unknown>;
  extras?: Record<string, unknown>;
}

export interface UserProfile {
  id: string;
  traits: UserTraits;
  filters?: {
    maxDistanceMiles?: number;
    ageRange?: { min?: number; max?: number };
    smoking?: string;
  };
  interactions?: Array<{
    candidateId: string;
    type: string;
    timestamp?: string;
  }>;
}

export class ReciprocalMatcher {
  private readonly exposures = new Map<string, number>();
  private readonly defaultTopN: number;

  constructor(opts?: { topN?: number; embeddingDimensions?: number }) {
    this.defaultTopN = typeof opts?.topN === "number" ? opts.topN : 5;
  }

  markExposure(id: string) {
    if (!id) return;
    this.exposures.set(id, (this.exposures.get(id) ?? 0) + 1);
  }

  exposureCount(id: string): number {
    return this.exposures.get(id) ?? 0;
  }

  scoreReciprocal(user: UserProfile | null, candidate: CandidateProfile) {
    return scoreReciprocalInternal(user?.traits ?? {}, normalizeCandidate(candidate));
  }

  topN(user: UserProfile | null, candidates: CandidateProfile[], count?: number) {
    const target = typeof count === "number" ? count : this.defaultTopN;
    return topN(
      user?.traits ?? {},
      candidates.map((candidate) => normalizeCandidate(candidate)),
      target
    );
  }
}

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

function normalizeCandidate(candidate: CandidateProfile): CandidateInput {
  return {
    id: candidate.id,
    profileText: candidate.profileText ?? "",
    metadata: candidate.metadata ?? {}
  };
}
