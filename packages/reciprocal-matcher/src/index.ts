import { ReciprocalMemoryStore } from "./store";
import {
  CandidateInput,
  UserTraits,
  buildCandidateVector,
  buildUserVector,
  cosineSimilarity
} from "./retrieval";
import { scoreReciprocalInternal, ScoreOut } from "./rerank";
import { getAdjustmentDelta, recordFeedback as enqueueFeedback } from "./bpr";
export {
  rerankWithFairness,
  defaultGroupKey,
  globalExposureStore
} from "./fairness";
export type { FairnessMetrics } from "./fairness";

export type { CandidateInput, UserTraits, ScoreOut };
export { ReciprocalMemoryStore };
export { enqueueFeedback as recordFeedback };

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
    const normalized = normalizeCandidate(candidate);
    const baseScore = scoreReciprocalInternal(user?.traits ?? {}, normalized);
    return applyBprAdjustments(baseScore, user?.id ?? null, normalized.id);
  }

  topN(user: UserProfile | null, candidates: CandidateProfile[], count?: number) {
    const target = typeof count === "number" ? count : this.defaultTopN;
    const normalizedN = Math.max(0, Math.min(target, candidates.length));
    const scored = candidates.map((candidate) => {
      const normalized = normalizeCandidate(candidate);
      const baseScore = scoreReciprocalInternal(user?.traits ?? {}, normalized);
      const adjusted = applyBprAdjustments(baseScore, user?.id ?? null, normalized.id);
      return { id: candidate.id, candidate: normalized, score: adjusted };
    });

    scored.sort((a, b) => {
      if (b.score.reciprocal !== a.score.reciprocal) {
        return b.score.reciprocal - a.score.reciprocal;
      }
      return a.id.localeCompare(b.id);
    });

    return scored.slice(0, normalizedN).map((entry) => ({ id: entry.id, score: entry.score }));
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


function applyBprAdjustments(score: ScoreOut, userId: string | null, candId: string): ScoreOut {
  if (!userId) {
    return score;
  }
  const delta = getAdjustmentDelta(userId, candId);
  if (!delta) {
    return score;
  }
  const clamp = (value: number) => {
    if (!Number.isFinite(value)) return 0;
    if (value < 0) return 0;
    if (value > 1) return 1;
    return Number(value.toFixed(4));
  };
  const adjustedUser = clamp(score.userLikes + delta);
  const adjustedCand = clamp(score.candLikes + delta * 0.6);
  const adjustedReciprocal = clamp(score.reciprocal + delta * 0.8);
  const blended = clamp((adjustedUser + adjustedCand + adjustedReciprocal) / 3);
  return {
    reciprocal: blended,
    userLikes: adjustedUser,
    candLikes: adjustedCand,
    reasons: score.reasons
  };
}
