import { describe, expect, it } from "vitest";

import { buildChemistryMatchSignals } from "./chemistryMatch";
import type { ChemistryInsightsV2 } from "./chemistryV2";

function buildInsights(overrides?: Partial<ChemistryInsightsV2>): ChemistryInsightsV2 {
  return {
    version: "v2",
    provider: "stub_visual_profile_v1",
    generatedAt: "2026-03-05T12:00:00.000Z",
    selectedPhotoIds: ["chem_1"],
    confidence: 0.82,
    authenticity: {
      suspectedHeavyFiltering: false,
    },
    visualAttraction: {
      warmth: 70,
      grooming: 76,
      expressiveness: 68,
      cameraPresence: 74,
      notes: ["clear_capture"],
    },
    styleTrendFit: {
      aesthetics: ["polished", "classic"],
      trendForwardScore: 61,
      polishScore: 73,
      venueSignals: ["city_social"],
    },
    premiumPolishCues: {
      premiumCueLevel: "medium",
      notes: ["consistent_polish"],
    },
    exclusions: [
      "no_sensitive_traits",
      "no_ethnicity_inference",
      "no_exact_price_estimation",
      "no_public_hotness_score",
    ],
    ...overrides,
  };
}

describe("buildChemistryMatchSignals", () => {
  it("preserves legacy chemistry overlap when chemistry v2 reranking is off", () => {
    const result = buildChemistryMatchSignals({
      seekerTags: ["hiking", "travel", "coffee"],
      candidateTags: ["travel", "coffee", "art"],
      seekerInsights: null,
      candidateInsights: null,
      maxBoost: 10,
      chemistryV2Enabled: false,
    });

    expect(result).toEqual({
      source: "v1",
      similarity: 0.5,
      boost: 5,
      sharedTags: ["travel", "coffee"],
      explanationTokens: [],
    });
  });

  it("falls back cleanly when chemistry v2 is on but insights are missing", () => {
    const result = buildChemistryMatchSignals({
      seekerTags: [],
      candidateTags: [],
      seekerInsights: null,
      candidateInsights: null,
      maxBoost: 10,
      chemistryV2Enabled: true,
    });

    expect(result.source).toBe("none");
    expect(result.boost).toBe(0);
    expect(result.sharedTags).toEqual([]);
  });

  it("uses chemistry v2 pair-fit when both sides have insights", () => {
    const result = buildChemistryMatchSignals({
      seekerTags: ["coffee", "travel"],
      candidateTags: ["travel", "art"],
      seekerInsights: buildInsights(),
      candidateInsights: buildInsights({
        selectedPhotoIds: ["chem_2"],
        styleTrendFit: {
          aesthetics: ["polished", "classic"],
          trendForwardScore: 64,
          polishScore: 70,
          venueSignals: ["city_social"],
        },
        premiumPolishCues: {
          premiumCueLevel: "medium",
          notes: ["consistent_polish"],
        },
      }),
      maxBoost: 10,
      chemistryV2Enabled: true,
    });

    expect(result.source).toBe("v2");
    expect(result.similarity).toBeGreaterThan(0.5);
    expect(result.boost).toBeGreaterThan(5);
    expect(result.boost).toBeLessThanOrEqual(10);
    expect(result.sharedTags).toEqual(["travel"]);
    expect(result.explanationTokens).toContain("style_fit");
  });
});
