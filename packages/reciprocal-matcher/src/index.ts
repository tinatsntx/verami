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
  preferenceAdjustments?: Record<string, number>;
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
    const reconciledTraits = applyPreferenceAdjustments(user?.traits ?? {}, user?.preferenceAdjustments);
    const baseScore = scoreReciprocalInternal(reconciledTraits, normalized);
    return applyBprAdjustments(baseScore, user?.id ?? null, normalized.id);
  }

  topN(user: UserProfile | null, candidates: CandidateProfile[], count?: number) {
    const target = typeof count === "number" ? count : this.defaultTopN;
    const normalizedN = Math.max(0, Math.min(target, candidates.length));
    const reconciledTraits = applyPreferenceAdjustments(user?.traits ?? {}, user?.preferenceAdjustments);
    const scored = candidates.map((candidate) => {
      const normalized = normalizeCandidate(candidate);
      const baseScore = scoreReciprocalInternal(reconciledTraits, normalized);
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
  candidate: { id: string; profileText: string; metadata: Record<string, unknown> },
  preferenceAdjustments?: Record<string, number>
): ScoreOut {
  const reconciledTraits = applyPreferenceAdjustments(userTraits, preferenceAdjustments);
  return scoreReciprocalInternal(reconciledTraits, candidate);
}

export function topN(
  userTraits: UserTraits,
  candidates: Array<{ id: string; profileText: string; metadata: Record<string, unknown> }>,
  N: number,
  preferenceAdjustments?: Record<string, number>
): Array<{ id: string; score: ScoreOut }> {
  const normalizedN = Math.max(0, Math.min(N, candidates.length));
  const reconciledTraits = applyPreferenceAdjustments(userTraits, preferenceAdjustments);
  const scored = candidates.map((candidate) => ({
    id: candidate.id,
    candidate,
    score: scoreReciprocalInternal(reconciledTraits, candidate)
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

function applyPreferenceAdjustments(
  traits: UserTraits,
  adjustments?: Record<string, number>
): UserTraits {
  if (!adjustments || !Object.keys(adjustments).length) {
    return traits;
  }
  const next: UserTraits = {};
  Object.entries(traits).forEach(([key, entry]) => {
    const delta = adjustments[key] ?? 0;
    if (!delta) {
      next[key] = entry;
      return;
    }
    const nextConfidence = clampConfidence((entry?.confidence ?? 0) + delta);
    next[key] = { ...entry, confidence: nextConfidence };
  });
  return next;
}

function clampConfidence(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return Number(value.toFixed(4));
}

export function reconcilePreferences(
  userTraits: UserTraits,
  feedback: Array<{ type: "like" | "skip"; candidate: { metadata?: Record<string, unknown> } }>
): Record<string, number> {
  const adjustments: Record<string, number> = {};
  const likes = feedback.filter((entry) => entry.type === "like");
  if (!likes.length) return adjustments;

  const dampForCount = (count: number) => {
    if (count >= 3) return 0.3;
    if (count === 2) return 0.25;
    if (count === 1) return 0.15;
    return 0;
  };

  const smokingViolations = likes.filter(
    (entry) => String(entry.candidate?.metadata?.smoking ?? "").toLowerCase() === "yes"
  ).length;
  if (smokingViolations > 0) {
    adjustments.smoking = -dampForCount(smokingViolations);
  }

  const preferredDistanceRaw =
    userTraits?.distance_flex?.value ?? userTraits?.distance_preference_miles?.value ?? null;
  const preferredDistance = Number(preferredDistanceRaw);
  if (Number.isFinite(preferredDistance)) {
    const farLikes = likes.filter((entry) => {
      const miles = Number(entry.candidate?.metadata?.distanceMiles);
      return Number.isFinite(miles) && miles > (preferredDistance as number) * 1.5;
    }).length;
    if (farLikes > 0) {
      adjustments.distance_flex = -dampForCount(farLikes);
    }
  }

  return adjustments;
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
