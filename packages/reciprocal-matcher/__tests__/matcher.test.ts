import { topN, scoreReciprocal, reconcilePreferences } from "../src";

const userTraits = {
  relationship_intent: { value: "long_term", confidence: 0.9 },
  distance_preference_miles: { value: 20, confidence: 0.8 },
  smoking_preference: { value: "never", confidence: 0.7 },
  availability_pattern: { value: "weekend_mornings", confidence: 0.6 }
} as const;

const candidates = [
  {
    id: "cand_a",
    profileText: "Long-term minded, never smokes, loves Saturday hikes",
    metadata: {
      distanceMiles: 12,
      age: 31,
      smoking: "never",
      replyRate: 0.6
    }
  },
  {
    id: "cand_b",
    profileText: "Casual vibe, weekday evenings only",
    metadata: {
      distanceMiles: 38,
      age: 34,
      smoking: "social",
      replyRate: 0.4
    }
  },
  {
    id: "cand_c",
    profileText: "Serious about commitment, weekend mornings free",
    metadata: {
      distanceMiles: 18,
      age: 29,
      smoking: "never",
      replyRate: 0.55
    }
  }
];

describe("reciprocal matcher", () => {
  const originalMode = process.env.SENSITIVE_PREFS_RANKING_MODE;

  afterAll(() => {
    process.env.SENSITIVE_PREFS_RANKING_MODE = originalMode;
  });

  it("produces deterministic top-N ordering", () => {
    const firstRun = topN(userTraits, candidates, 2);
    const secondRun = topN(userTraits, candidates, 2);

    expect(firstRun).toEqual(secondRun);
    expect(firstRun).toHaveLength(2);
    expect(firstRun[0].id).toBe("cand_a");
    expect(firstRun[1].id).toBe("cand_c");
  });

  it("ensures reciprocal exceeds one-sided scores", () => {
    const score = scoreReciprocal(userTraits, candidates[0]);
    expect(score.reciprocal).toBeGreaterThanOrEqual(score.userLikes);
    expect(score.reciprocal).toBeGreaterThanOrEqual(score.candLikes);
  });

  it("returns reasons referencing matched traits", () => {
    const score = scoreReciprocal(userTraits, candidates[0]);
    expect(score.reasons.length).toBeGreaterThan(0);
    const hasTraitReason = score.reasons.some((reason) =>
      /relationship|smoking|distance|weekend/i.test(reason)
    );
    expect(hasTraitReason).toBe(true);
  });

  it("respects preference-only height ranges when enabled", () => {
    process.env.SENSITIVE_PREFS_RANKING_MODE = "preference_only";
    const traits = {
      ...userTraits,
      height_pref_min: { value: 180, confidence: 0.9 }
    };
    const tall = {
      id: "cand_tall",
      profileText: "Tall adventurer",
      metadata: { distanceMiles: 12, smoking: "never", height_cm: 185 }
    };
    const shorter = {
      id: "cand_short",
      profileText: "Closer to the city center",
      metadata: { distanceMiles: 12, smoking: "never", height_cm: 165 }
    };
    const tallScore = scoreReciprocal(traits, tall);
    const shortScore = scoreReciprocal(traits, shorter);
    expect(tallScore.reciprocal).toBeGreaterThan(shortScore.reciprocal);
  });

  it("adds soft boosts when ethnicity preferences overlap", () => {
    process.env.SENSITIVE_PREFS_RANKING_MODE = "preference_only";
    const traits = {
      ...userTraits,
      ethnicity_pref: { value: ["Latine"], confidence: 0.9 }
    };
    const overlapping = {
      id: "cand_overlap",
      profileText: "Culture-first connection",
      metadata: { distanceMiles: 10, smoking: "never", ethnicity: ["Latine", "Asian"] }
    };
    const neutral = {
      id: "cand_neutral",
      profileText: "Explorer",
      metadata: { distanceMiles: 10, smoking: "never", ethnicity: ["White"] }
    };
    const overlapScore = scoreReciprocal(traits, overlapping);
    const neutralScore = scoreReciprocal(traits, neutral);
    expect(overlapScore.reciprocal).toBeGreaterThan(neutralScore.reciprocal);
  });

  it("reconciles preferences when likes contradict filters", () => {
    const adjustments = reconcilePreferences(
      {
        ...userTraits,
        distance_flex: { value: 10, confidence: 0.8 }
      },
      [
        { type: "like", candidate: { metadata: { smoking: "yes", distanceMiles: 40 } } },
        { type: "skip", candidate: { metadata: { smoking: "no", distanceMiles: 8 } } }
      ]
    );
    expect(adjustments.smoking).toBeLessThan(0);
    expect(adjustments.distance_flex).toBeLessThan(0);
  });

  it("caps reconciliation damp after repeated contradictions", () => {
    const adjustments = reconcilePreferences(
      userTraits,
      Array.from({ length: 3 }).map(() => ({
        type: "like" as const,
        candidate: { metadata: { smoking: "yes", distanceMiles: 60 } }
      }))
    );
    expect(adjustments.smoking).toBeCloseTo(-0.3);
    expect(adjustments.distance_flex).toBeCloseTo(-0.3);
  });
});
