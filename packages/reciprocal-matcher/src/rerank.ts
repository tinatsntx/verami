import { buildCandidateVector, buildUserVector, CandidateInput, UserTraits, cosineSimilarity } from "./retrieval";

export interface ScoreOut {
  reciprocal: number;
  userLikes: number;
  candLikes: number;
  reasons: string[];
}

const readSensitiveMode = () =>
  ((globalThis as any)?.process?.env?.SENSITIVE_PREFS_RANKING_MODE ?? "preference_only") as
    | "off"
    | "soft"
    | "preference_only";

export function scoreReciprocalInternal(userTraits: UserTraits, candidate: CandidateInput): ScoreOut {
  const userVector = buildUserVector(userTraits);
  const candidateVector = buildCandidateVector(candidate);
  const similarity = cosineSimilarity(userVector, candidateVector);
  const baseUserLikes = clamp01((similarity + 1) / 2);
  const constraint = evaluateConstraints(userTraits, candidate.metadata ?? {});
  const adjustedUserLikes = clamp01(baseUserLikes * constraint.multiplier);
  const candidateAffinity = deriveCandidateAffinity(candidate.metadata ?? {});
  const candLikes = clamp01((similarity + 1) / 2 * 0.8 + candidateAffinity * 0.2);
  const rawReciprocal = clamp01(((adjustedUserLikes + candLikes) / 2) * constraint.multiplier);
  let reciprocal = clamp01(Math.max(rawReciprocal, adjustedUserLikes + 0.01, candLikes + 0.01));
  reciprocal = applySensitivePreferenceOnly(userTraits, candidate.metadata ?? {}, reciprocal);
  const reasons = buildReasons(userTraits, candidate, constraint.reasons);
  return {
    reciprocal,
    userLikes: adjustedUserLikes,
    candLikes,
    reasons: reasons.length ? reasons : ["General profile alignment"]
  };
}

export function scoreToRankValue(score: ScoreOut): number {
  return score.reciprocal;
}

function evaluateConstraints(userTraits: UserTraits, metadata: Record<string, unknown>): { multiplier: number; reasons: string[] } {
  const reasons: string[] = [];
  let multiplier = 1;

  const preferredDistance = readNumericTrait(userTraits, "distance_preference_miles");
  const distance = typeof metadata.distanceMiles === "number" ? metadata.distanceMiles : null;
  if (distance != null && preferredDistance != null) {
    if (distance <= preferredDistance + 5) {
      reasons.push(`Within ~${Math.round(distance)} miles of preference`);
      multiplier *= 1.05;
    } else {
      reasons.push(`Further than preferred distance (${Math.round(distance)} mi)`);
      multiplier *= 0.85;
    }
  }

  const preferredSmoking = readStringTrait(userTraits, "smoking_preference");
  const smoking = typeof metadata.smoking === "string" ? metadata.smoking.toLowerCase() : null;
  if (preferredSmoking && smoking) {
    if (smoking.includes(preferredSmoking.replace(/_/g, ""))) {
      reasons.push("Matches smoking preference");
      multiplier *= 1.03;
    } else {
      reasons.push("Smoking preference mismatch");
      multiplier *= 0.88;
    }
  }

  const preferredAge = readNumericTrait(userTraits, "preferred_age");
  const candidateAge = typeof metadata.age === "number" ? metadata.age : null;
  if (candidateAge != null && preferredAge != null) {
    const delta = Math.abs(candidateAge - preferredAge);
    if (delta <= 4) {
      reasons.push("Age aligns with target range");
      multiplier *= 1.02;
    } else if (delta > 8) {
      reasons.push("Age farther from target range");
      multiplier *= 0.92;
    }
  }

  return { multiplier: clampMultiplier(multiplier), reasons };
}

function deriveCandidateAffinity(metadata: Record<string, unknown>): number {
  const replyRate = typeof metadata.replyRate === "number" ? metadata.replyRate : 0;
  if (replyRate > 0 && replyRate <= 1) {
    return replyRate;
  }
  return 0.5;
}

function buildReasons(userTraits: UserTraits, candidate: CandidateInput, baseReasons: string[]): string[] {
  const reasons = [...baseReasons];
  const lowerText = (candidate.profileText || "").toLowerCase();
  Object.entries(userTraits).forEach(([key, trait]) => {
    if (!trait) return;
    const valueString = String(trait.value).toLowerCase();
    if (!valueString || valueString === "true" || valueString === "false") return;
    if (lowerText.includes(valueString)) {
      reasons.push(`Shares your ${key.replace(/_/g, " ")} (${valueString})`);
    }
  });
  return Array.from(new Set(reasons));
}

function readNumericTrait(traits: UserTraits, key: string): number | null {
  const entry = traits[key];
  if (!entry) return null;
  const numeric = Number(entry.value);
  return Number.isFinite(numeric) ? numeric : null;
}

function readStringTrait(traits: UserTraits, key: string): string | null {
  const entry = traits[key];
  if (!entry) return null;
  const value = String(entry.value).toLowerCase();
  return value.length ? value : null;
}

function clampMultiplier(value: number): number {
  if (!Number.isFinite(value)) return 1;
  if (value < 0.5) return 0.5;
  if (value > 1.2) return 1.2;
  return Number(value.toFixed(3));
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return Number(value.toFixed(4));
}

function applySensitivePreferenceOnly(
  userTraits: UserTraits,
  metadata: Record<string, unknown>,
  base: number
): number {
  const sensitiveMode = readSensitiveMode();
  if (sensitiveMode === "off") {
    return base;
  }

  const clamp = (value: number) => {
    if (!Number.isFinite(value)) return 0;
    if (value < 0) return 0;
    if (value > 1) return 1;
    return Number(value.toFixed(4));
  };

  let score = base;

  const userMin = Number(userTraits?.height_pref_min?.value ?? NaN);
  const userMax = Number(userTraits?.height_pref_max?.value ?? NaN);
  const candidateHeight = Number(metadata?.height_cm ?? NaN);
  if (!Number.isNaN(candidateHeight)) {
    if (!Number.isNaN(userMin) && candidateHeight < userMin) {
      score *= sensitiveMode === "soft" ? 0.98 : 0.95;
    } else if (!Number.isNaN(userMax) && candidateHeight > userMax) {
      score *= sensitiveMode === "soft" ? 0.98 : 0.95;
    }
  }

  const ethnicityPref = Array.isArray(userTraits?.ethnicity_pref?.value)
    ? (userTraits.ethnicity_pref.value as unknown[])
        .map((entry) => (typeof entry === "string" ? entry : String(entry)))
        .filter(Boolean)
    : [];
  const candidateEthnicity = Array.isArray(metadata?.ethnicity)
    ? (metadata.ethnicity as unknown[])
        .map((entry) => (typeof entry === "string" ? entry : String(entry)))
        .filter(Boolean)
    : [];

  if (ethnicityPref.length && candidateEthnicity.length) {
    const overlap = candidateEthnicity.some((entry) =>
      ethnicityPref.includes(entry)
    );
    if (overlap) {
      score += sensitiveMode === "soft" ? 0.01 : 0.02;
    }
  }

  return clamp(score);
}
