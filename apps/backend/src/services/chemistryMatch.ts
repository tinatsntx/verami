import { chemistryV2MatchRankingEnabled } from "../config/flags";
import { computeJaccard } from "./chemistry";
import { computeChemistryV2PairFit, parseChemistryInsightsV2 } from "./chemistryV2";

export type ChemistryMatchSignals = {
  source: "none" | "v1" | "v2";
  similarity: number;
  boost: number;
  sharedTags: string[];
  explanationTokens: string[];
};

type ChemistryMatchSignalsInput = {
  seekerTags: string[];
  candidateTags: string[];
  seekerInsights: unknown;
  candidateInsights: unknown;
  maxBoost: number;
  chemistryV2Enabled?: boolean;
};

function round3(value: number): number {
  return Number(value.toFixed(3));
}

function clamp(value: number, min = 0, max = 1): number {
  return Math.max(min, Math.min(max, value));
}

function findSharedTags(left: string[], right: string[]): string[] {
  if (!left.length || !right.length) {
    return [];
  }
  const rightSet = new Set(right);
  const shared = left.filter((tag) => rightSet.has(tag));
  return Array.from(new Set(shared)).slice(0, 4);
}

export function buildChemistryMatchSignals(input: ChemistryMatchSignalsInput): ChemistryMatchSignals {
  const sharedTags = findSharedTags(input.seekerTags, input.candidateTags);
  const chemistryV2Ranking = input.chemistryV2Enabled ?? chemistryV2MatchRankingEnabled();

  if (chemistryV2Ranking) {
    const pairFit = computeChemistryV2PairFit(
      parseChemistryInsightsV2(input.seekerInsights),
      parseChemistryInsightsV2(input.candidateInsights),
    );
    if (pairFit) {
      const similarity = round3(clamp(pairFit.score));
      return {
        source: "v2",
        similarity,
        boost: round3(input.maxBoost * similarity),
        sharedTags,
        explanationTokens: [...pairFit.tokens],
      };
    }
  }

  const legacySimilarity = round3(clamp(computeJaccard(input.seekerTags, input.candidateTags)));
  if (legacySimilarity > 0) {
    return {
      source: "v1",
      similarity: legacySimilarity,
      boost: round3(input.maxBoost * legacySimilarity),
      sharedTags,
      explanationTokens: [],
    };
  }

  return {
    source: "none",
    similarity: 0,
    boost: 0,
    sharedTags,
    explanationTokens: [],
  };
}
