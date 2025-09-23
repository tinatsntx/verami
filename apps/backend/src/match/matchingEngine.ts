import { buildExplanations } from "./explanations";

export type Coordinates = {
  latitude: number;
  longitude: number;
};

export type Lifestyle = {
  smoking?: "yes" | "no" | "sometimes" | "open" | null;
  drinking?: "yes" | "no" | "sometimes" | "open" | null;
  wantsKids?: "yes" | "no" | "open" | null;
};

export type MatchCandidate = {
  id: string;
  displayName?: string | null;
  name: string;
  pronouns?: string | null;
  city?: string | null;
  neighborhood?: string | null;
  occupation?: string | null;
  age?: number | null;
  interests: string[];
  values: string[];
  availability?: string[];
  lifestyle?: Lifestyle | null;
  dealbreakers?: string[];
  readyFor?: string[] | null;
  tagline?: string | null;
  about?: string | null;
  location?: Coordinates | null;
};

export type CandidateSnapshot = MatchCandidate;

export type MatchContext = {
  ageRange?: { min?: number | null; max?: number | null };
  maxDistanceKm?: number | null;
  interests?: string[];
  values?: string[];
  availability?: string[];
  lifestyle?: Lifestyle | null;
  dealbreakers?: string[];
  location?: Coordinates | null;
  intent?: "casual" | "long_term" | "exploring" | null;
};

export type MatchFeatures = {
  interestOverlap: string[];
  availabilityOverlap: string[];
  lifestyleAlignment: string[];
  lifestyleDifferences: string[];
};

export type MatchAnalysis = {
  candidate: MatchCandidate;
  score: number;
  features: MatchFeatures;
  breakdown: DeterministicScoreBreakdown;
};

export type MatchScore = {
  candidate: MatchCandidate;
  score: number;
  reasons: string[];
  conflicts: string[];
};

export type DeterministicScoreBreakdown = {
  interestRatio: number;
  availabilityRatio: number;
  lifestyleAffinity: number;
  distanceKm: number | null;
};

const WEIGHTS = {
  interests: 0.4,
  availability: 0.3,
  lifestyle: 0.3,
} as const;

const EARTH_RADIUS_KM = 6371;

function toRadians(value: number): number {
  return (value * Math.PI) / 180;
}

function distanceKm(a: Coordinates, b: Coordinates): number {
  const dLat = toRadians(b.latitude - a.latitude);
  const dLon = toRadians(b.longitude - a.longitude);

  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);

  const haversine =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.sin(dLon / 2) * Math.sin(dLon / 2) * Math.cos(lat1) * Math.cos(lat2);

  const c = 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
  return EARTH_RADIUS_KM * c;
}

function normalizeList(values: string[] | undefined | null): string[] {
  if (!values?.length) return [];
  return Array.from(new Set(values.map((value) => value.trim()).filter((value) => value.length > 0)));
}

function intersectStrings(a: string[] | undefined, b: string[] | undefined): string[] {
  const left = normalizeList(a);
  const rightSet = new Set(normalizeList(b));
  return left.filter((value) => rightSet.has(value));
}

function withinAgeRange(candidate: MatchCandidate, ctx: MatchContext): boolean {
  if (!ctx.ageRange) return true;
  if (typeof candidate.age !== "number") return true;
  const { min, max } = ctx.ageRange;
  if (typeof min === "number" && candidate.age < min) return false;
  if (typeof max === "number" && candidate.age > max) return false;
  return true;
}

function withinRadius(candidate: MatchCandidate, ctx: MatchContext): boolean {
  if (!ctx.maxDistanceKm || ctx.maxDistanceKm <= 0) return true;
  if (!ctx.location || !candidate.location) return true;
  const distance = distanceKm(ctx.location, candidate.location);
  return distance <= ctx.maxDistanceKm;
}

function lifestyleMismatch(contextValue: Lifestyle[keyof Lifestyle], candidateValue: Lifestyle[keyof Lifestyle]): boolean {
  if (!contextValue || contextValue === "open") return false;
  if (!candidateValue) return false;
  return contextValue !== candidateValue;
}

function hasDealbreakerConflict(candidate: MatchCandidate, ctx: MatchContext): boolean {
  const seekerDealbreakers = normalizeList(ctx.dealbreakers);
  if (!seekerDealbreakers.length) return false;
  const candidateTraits = normalizeList(candidate.dealbreakers);
  return seekerDealbreakers.some((trait) => candidateTraits.includes(trait));
}

function passesHardFilters(candidate: MatchCandidate, ctx: MatchContext): boolean {
  if (!withinAgeRange(candidate, ctx)) return false;
  if (!withinRadius(candidate, ctx)) return false;

  const lifestyle = candidate.lifestyle || {};
  const seekerLifestyle = ctx.lifestyle || {};

  const strictLifestyleKeys: Array<keyof Lifestyle> = ["smoking"];
  for (const key of strictLifestyleKeys) {
    if (lifestyleMismatch(seekerLifestyle[key] ?? null, lifestyle[key] ?? null)) {
      return false;
    }
  }

  if (hasDealbreakerConflict(candidate, ctx)) return false;

  return true;
}

function computeLifestyleAlignment(candidate: MatchCandidate, ctx: MatchContext) {
  const lifestyle = candidate.lifestyle || {};
  const seekerLifestyle = ctx.lifestyle || {};

  const aligned: string[] = [];
  const differences: string[] = [];
  let comparisons = 0;
  let matches = 0;

  (["smoking", "drinking", "wantsKids"] as Array<keyof Lifestyle>).forEach((key) => {
    const seekerValue = seekerLifestyle[key];
    const candidateValue = lifestyle[key];
    if (!seekerValue || seekerValue === "open" || !candidateValue) {
      return;
    }
    comparisons += 1;
    if (seekerValue === candidateValue) {
      matches += 1;
      aligned.push(formatLifestyleLabel(key, candidateValue));
    } else {
      differences.push(formatLifestyleMismatch(key, seekerValue, candidateValue));
    }
  });

  const affinity = comparisons > 0 ? matches / comparisons : 0.5;

  return { aligned, differences, affinity };
}

function formatLifestyleLabel(key: keyof Lifestyle, value: string): string {
  const labelMap: Record<keyof Lifestyle, string> = {
    smoking: "smoking",
    drinking: "drinking",
    wantsKids: "plans for kids",
  };
  return `Aligned on ${labelMap[key]} (${value})`;
}

function formatLifestyleMismatch(key: keyof Lifestyle, seeker: string, candidate: string): string {
  const labelMap: Record<keyof Lifestyle, string> = {
    smoking: "smoking",
    drinking: "drinking",
    wantsKids: "plans for kids",
  };
  return `${labelMap[key]} preference differs (you: ${seeker}, match: ${candidate})`;
}

function calculateScore(
  interestRatio: number,
  availabilityRatio: number,
  lifestyleAffinity: number,
): number {
  const weighted =
    interestRatio * WEIGHTS.interests + availabilityRatio * WEIGHTS.availability + lifestyleAffinity * WEIGHTS.lifestyle;
  const clamped = Math.max(0, Math.min(100, Math.round(weighted * 100)));
  return clamped;
}

type CandidateMetrics = {
  interestOverlap: string[];
  availabilityOverlap: string[];
  lifestyleSummary: ReturnType<typeof computeLifestyleAlignment>;
  interestRatio: number;
  availabilityRatio: number;
  lifestyleAffinity: number;
  distanceKm: number | null;
};

function computeCandidateMetrics(candidate: MatchCandidate, ctx: MatchContext): CandidateMetrics | null {
  if (!passesHardFilters(candidate, ctx)) {
    return null;
  }

  const candidateInterests = normalizeList(candidate.interests);
  const interestOverlap = intersectStrings(ctx.interests, candidateInterests);

  const candidateAvailability = normalizeList(candidate.availability);
  const availabilityOverlap = intersectStrings(ctx.availability, candidateAvailability);

  const interestDenominator = Math.max(
    normalizeList(ctx.interests).length,
    candidateInterests.length,
    interestOverlap.length || 1,
  );
  const availabilityDenominator = Math.max(
    normalizeList(ctx.availability).length,
    candidateAvailability.length,
    availabilityOverlap.length || 1,
  );

  const interestRatio = interestOverlap.length / interestDenominator;
  const availabilityRatio = availabilityOverlap.length / availabilityDenominator;

  const lifestyleSummary = computeLifestyleAlignment(candidate, ctx);
  const lifestyleAffinity = lifestyleSummary.affinity;

  const distance = ctx.location && candidate.location ? distanceKm(ctx.location, candidate.location) : null;

  return {
    interestOverlap,
    availabilityOverlap,
    lifestyleSummary,
    interestRatio,
    availabilityRatio,
    lifestyleAffinity,
    distanceKm: distance,
  };
}

export function deterministicScoreBreakdown(
  candidate: MatchCandidate,
  ctx: MatchContext,
): DeterministicScoreBreakdown | null {
  const metrics = computeCandidateMetrics(candidate, ctx);
  if (!metrics) {
    return null;
  }

  return {
    interestRatio: metrics.interestRatio,
    availabilityRatio: metrics.availabilityRatio,
    lifestyleAffinity: metrics.lifestyleAffinity,
    distanceKm: metrics.distanceKm,
  };
}

export function evaluateCandidate(candidate: MatchCandidate, ctx: MatchContext): MatchAnalysis | null {
  const metrics = computeCandidateMetrics(candidate, ctx);
  if (!metrics) {
    return null;
  }

  const score = calculateScore(metrics.interestRatio, metrics.availabilityRatio, metrics.lifestyleAffinity);

  return {
    candidate,
    score,
    features: {
      interestOverlap: metrics.interestOverlap,
      availabilityOverlap: metrics.availabilityOverlap,
      lifestyleAlignment: metrics.lifestyleSummary.aligned,
      lifestyleDifferences: metrics.lifestyleSummary.differences,
    },
    breakdown: {
      interestRatio: metrics.interestRatio,
      availabilityRatio: metrics.availabilityRatio,
      lifestyleAffinity: metrics.lifestyleAffinity,
      distanceKm: metrics.distanceKm,
    },
  };
}

export function evaluateCandidates(candidates: MatchCandidate[], ctx: MatchContext): MatchAnalysis[] {
  return candidates
    .map((candidate) => evaluateCandidate(candidate, ctx))
    .filter((analysis): analysis is MatchAnalysis => analysis !== null)
    .sort((a, b) => b.score - a.score);
}

export function rankCandidates(candidates: MatchCandidate[], ctx: MatchContext, limit = 3): MatchScore[] {
  return evaluateCandidates(candidates, ctx)
    .slice(0, limit)
    .map((analysis) => {
      const explanations = buildExplanations(analysis, ctx);
      return {
        candidate: analysis.candidate,
        score: analysis.score,
        reasons: explanations.reasons,
        conflicts: explanations.conflicts,
      };
    });
}


