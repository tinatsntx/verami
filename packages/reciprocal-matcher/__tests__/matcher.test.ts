import { topN, scoreReciprocal } from "../src";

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
});
