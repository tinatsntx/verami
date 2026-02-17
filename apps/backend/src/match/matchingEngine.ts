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

export type PoliticalLeaning = "conservative" | "moderate" | "liberal" | "other" | "prefer_not";
export type PoliticalImportance = "not_important" | "somewhat" | "important" | "dealbreaker";
export type PoliticalOpenness = "yes" | "maybe" | "no" | "prefer_not";

export type PoliticsProfile = {
  consent?: boolean | null;
  leaning?: PoliticalLeaning | null;
  importance?: PoliticalImportance | null;
  openness?: PoliticalOpenness | null;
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
  heightCm?: number | null;
  politics?: PoliticsProfile | null;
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
  heightCm?: number | null;
  politics?: PoliticsProfile | null;
};

export type MatchFeatures = {
  interestOverlap: string[];
  availabilityOverlap: string[];
  lifestyleAlignment: string[];
  lifestyleDifferences: string[];
  politicsAlignment: string[];
  politicsDifferences: string[];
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
  politicsAffinity: number;
  heightAffinity: number;
  distanceKm: number | null;
};

const WEIGHTS = {
  interests: 0.35,
  availability: 0.25,
  lifestyle: 0.25,
  politics: 0.1,
  height: 0.05,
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

function explicitPoliticsDealbreakerMismatch(candidate: MatchCandidate, ctx: MatchContext): boolean {
  const seeker = ctx.politics;
  const other = candidate.politics;
  if (!seeker?.consent) return false;
  if (seeker.importance !== "dealbreaker") return false;
  if (seeker.openness !== "no") return false;
  if (!seeker.leaning || seeker.leaning === "prefer_not") return false;
  if (!other?.consent) return false;
  if (!other.leaning || other.leaning === "prefer_not") return false;
  return seeker.leaning !== other.leaning;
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
  if (explicitPoliticsDealbreakerMismatch(candidate, ctx)) return false;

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

function computePoliticsAffinity(candidate: MatchCandidate, ctx: MatchContext): {
  affinity: number;
  alignment: string[];
  differences: string[];
} {
  const seeker = ctx.politics;
  const other = candidate.politics;
  if (!seeker?.consent) {
    return { affinity: 0.5, alignment: [], differences: [] };
  }
  if (!seeker.leaning || seeker.leaning === "prefer_not") {
    return { affinity: 0.5, alignment: [], differences: [] };
  }
  if (!other?.consent || !other.leaning || other.leaning === "prefer_not") {
    return { affinity: 0.5, alignment: [], differences: [] };
  }

  if (seeker.leaning === other.leaning) {
    return {
      affinity: 1,
      alignment: ["Shared political leaning"],
      differences: [],
    };
  }

  const importance = seeker.importance ?? "somewhat";
  const openness = seeker.openness ?? "maybe";
  if (openness === "yes") {
    return {
      affinity: 0.7,
      alignment: [],
      differences: ["Different political leanings (you marked openness as yes)."],
    };
  }

  const affinityByImportance: Record<PoliticalImportance, number> = {
    not_important: 0.6,
    somewhat: 0.45,
    important: 0.3,
    dealbreaker: openness === "no" ? 0 : 0.15,
  };
  return {
    affinity: affinityByImportance[importance],
    alignment: [],
    differences: ["Political leanings differ."],
  };
}

function computeHeightAffinity(candidate: MatchCandidate, ctx: MatchContext): number {
  if (typeof ctx.heightCm !== "number" || typeof candidate.heightCm !== "number") {
    return 0.5;
  }
  const distance = Math.abs(ctx.heightCm - candidate.heightCm);
  if (distance <= 8) return 1;
  if (distance <= 15) return 0.8;
  if (distance <= 25) return 0.6;
  return 0.45;
}

function calculateScore(
  interestRatio: number,
  availabilityRatio: number,
  lifestyleAffinity: number,
  politicsAffinity: number,
  heightAffinity: number,
): number {
  const weighted =
    interestRatio * WEIGHTS.interests +
    availabilityRatio * WEIGHTS.availability +
    lifestyleAffinity * WEIGHTS.lifestyle +
    politicsAffinity * WEIGHTS.politics +
    heightAffinity * WEIGHTS.height;
  const clamped = Math.max(0, Math.min(100, Math.round(weighted * 100)));
  return clamped;
}

type CandidateMetrics = {
  interestOverlap: string[];
  availabilityOverlap: string[];
  lifestyleSummary: ReturnType<typeof computeLifestyleAlignment>;
  politicsSummary: ReturnType<typeof computePoliticsAffinity>;
  interestRatio: number;
  availabilityRatio: number;
  lifestyleAffinity: number;
  politicsAffinity: number;
  heightAffinity: number;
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
  const politicsSummary = computePoliticsAffinity(candidate, ctx);
  const politicsAffinity = politicsSummary.affinity;
  const heightAffinity = computeHeightAffinity(candidate, ctx);

  const distance = ctx.location && candidate.location ? distanceKm(ctx.location, candidate.location) : null;

  return {
    interestOverlap,
    availabilityOverlap,
    lifestyleSummary,
    interestRatio,
    availabilityRatio,
    lifestyleAffinity,
    politicsSummary,
    politicsAffinity,
    heightAffinity,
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
    politicsAffinity: metrics.politicsAffinity,
    heightAffinity: metrics.heightAffinity,
    distanceKm: metrics.distanceKm,
  };
}

export function evaluateCandidate(candidate: MatchCandidate, ctx: MatchContext): MatchAnalysis | null {
  const metrics = computeCandidateMetrics(candidate, ctx);
  if (!metrics) {
    return null;
  }

  const score = calculateScore(
    metrics.interestRatio,
    metrics.availabilityRatio,
    metrics.lifestyleAffinity,
    metrics.politicsAffinity,
    metrics.heightAffinity,
  );

  return {
    candidate,
    score,
    features: {
      interestOverlap: metrics.interestOverlap,
      availabilityOverlap: metrics.availabilityOverlap,
      lifestyleAlignment: metrics.lifestyleSummary.aligned,
      lifestyleDifferences: metrics.lifestyleSummary.differences,
      politicsAlignment: metrics.politicsSummary.alignment,
      politicsDifferences: metrics.politicsSummary.differences,
    },
    breakdown: {
      interestRatio: metrics.interestRatio,
      availabilityRatio: metrics.availabilityRatio,
      lifestyleAffinity: metrics.lifestyleAffinity,
      politicsAffinity: metrics.politicsAffinity,
      heightAffinity: metrics.heightAffinity,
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


