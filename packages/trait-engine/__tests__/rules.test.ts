import { inferFromEvidence } from "../src/rules";

describe("inferFromEvidence", () => {
  it("should return default traits when evidence is empty", () => {
    const evidence = {
      intake: {},
      calibration: {},
      freeText: [],
      conciergeMessageIds: [],
    };
    const result = inferFromEvidence(evidence);

    expect(result.traits).toEqual({
      distance_flex: { value: 25, confidence: 0.25 },
      smoking: { value: "any", confidence: 0.2 },
      relationship_intent: { value: "unsure", confidence: 0.2 },
    });
    expect(result.insights).toEqual([]);
  });

  describe("Intent Rules", () => {
    it("should infer long-term intent and insight from intake", () => {
      const evidence = {
        intake: { relationshipIntent: "looking for something serious" },
        calibration: {},
        freeText: [],
        conciergeMessageIds: [],
      };
      const result = inferFromEvidence(evidence);

      expect(result.traits.relationship_intent).toEqual({
        value: "long_term",
        confidence: 0.92, // intake overrides kicks in over CONFIDENCE.high (0.9)
      });
      expect(result.insights).toContain("Focused on long-term alignment.");
    });

    it("should infer casual intent and insight from calibration", () => {
      const evidence = {
        intake: {},
        calibration: { intent: "casual dating" },
        freeText: [],
        conciergeMessageIds: [],
      };
      const result = inferFromEvidence(evidence);

      expect(result.traits.relationship_intent).toEqual({
        value: "casual",
        confidence: 0.9,
      });
      expect(result.insights).toContain("Prefers low-pressure connections.");
    });

    it("should infer friendship first intent and insight from intake intent key", () => {
      const evidence = {
        intake: { intent: "friends first" },
        calibration: {},
        freeText: [],
        conciergeMessageIds: [],
      };
      const result = inferFromEvidence(evidence);

      expect(result.traits.relationship_intent).toEqual({
        value: "friendship_first",
        confidence: 0.9,
      });
      expect(result.insights).toContain("Seeks companionship before commitment.");
    });

    it("should infer openness to relocation from intake", () => {
      const evidence = {
        intake: { openness: "open to relocation", relationshipIntent: "looking" }, // needs intent source otherwise it returns early in applyIntentRules
        calibration: {},
        freeText: [],
        conciergeMessageIds: [],
      };
      const result = inferFromEvidence(evidence);

      expect(result.traits.relationship_openness).toEqual({
        value: "open_to_relocation",
        confidence: 0.65, // CONFIDENCE.medium
      });
      expect(result.insights).toContain("Open to relocating for the right match.");
    });
  });

  describe("Lifestyle Rules", () => {
    it("should infer never smoking preference from intake", () => {
      const evidence = {
        intake: { smoking: "never" },
        calibration: {},
        freeText: [],
        conciergeMessageIds: [],
      };
      const result = inferFromEvidence(evidence);

      // 0.92 comes from overrides since it uses intake.smoking directly which applies intake overrides
      expect(result.traits.smoking_preference).toEqual({
        value: "never",
        confidence: 0.92,
      });
      expect(result.traits.smoking).toEqual({
        value: "no",
        confidence: 0.92, // Overrides hit
      });
      expect(result.insights).toContain("Prefers non-smoking matches.");
    });

    it("should infer social smoking preference from lifestyle.smoking", () => {
      const evidence = {
        intake: { lifestyle: { smoking: "social" } }, // `readPath` reads deeply if dot separated path, which means intake -> lifestyle -> smoking
        calibration: {},
        freeText: [],
        conciergeMessageIds: [],
      };
      const result = inferFromEvidence(evidence);

      expect(result.traits.smoking_preference).toEqual({
        value: "social",
        confidence: 0.7, // CONFIDENCE.mid
      });
      expect(result.traits.smoking).toEqual({
        value: "sometimes",
        confidence: 0.7, // CONFIDENCE.mid
      });
    });

    it("should infer habitual smoking preference from habits.smoking", () => {
      const evidence = {
        intake: { habits: { smoking: "daily" } },
        calibration: {},
        freeText: [],
        conciergeMessageIds: [],
      };
      const result = inferFromEvidence(evidence);

      expect(result.traits.smoking_preference).toEqual({
        value: "habitual",
        confidence: 0.7,
      });
      expect(result.traits.smoking).toEqual({
        value: "any",
        confidence: 0.7,
      });
    });

    it("should infer drinking preference from intake", () => {
      const evidence = {
        intake: { drinking: "social" },
        calibration: {},
        freeText: [],
        conciergeMessageIds: [],
      };
      const result = inferFromEvidence(evidence);

      expect(result.traits.drinking_preference).toEqual({
        value: "social",
        confidence: 0.5, // CONFIDENCE.low
      });
    });
  });

  describe("Distance Rules", () => {
    it("should infer distance from maxDistanceMiles", () => {
      const evidence = {
        intake: { maxDistanceMiles: 50 },
        calibration: {},
        freeText: [],
        conciergeMessageIds: [],
      };
      const result = inferFromEvidence(evidence);

      expect(result.traits.distance_preference_miles).toEqual({
        value: 50,
        confidence: 0.7,
      });
      expect(result.traits.distance_flex).toEqual({
        value: 50,
        confidence: 0.7,
      });
      expect(result.insights).toContain("Comfortable meeting within ~50 miles.");
    });

    it("should infer distance from maxDistanceKm and convert to miles", () => {
      const evidence = {
        intake: { maxDistanceKm: 100 }, // ~62 miles
        calibration: {},
        freeText: [],
        conciergeMessageIds: [],
      };
      const result = inferFromEvidence(evidence);

      expect(result.traits.distance_preference_miles).toEqual({
        value: 62, // 100 * 0.621371 = 62.1371 => Math.round() = 62
        confidence: 0.7,
      });
      expect(result.traits.distance_flex).toEqual({
        value: 62,
        confidence: 0.7,
      });
      expect(result.insights).toContain("Comfortable meeting within ~62 miles.");
    });
  });

  describe("Availability Rules", () => {
    it("should infer weekend mornings availability from intake", () => {
      const evidence = {
        intake: { weekendAvailability: "Saturday morning" },
        calibration: {},
        freeText: [],
        conciergeMessageIds: [],
      };
      const result = inferFromEvidence(evidence);

      expect(result.traits.availability_pattern).toEqual({
        value: "weekend_mornings",
        confidence: 0.5,
      });
      expect(result.insights).toContain("Weekend mornings are preferred for first meets.");
    });

    it("should infer weekday evenings availability from calibration", () => {
      const evidence = {
        intake: {},
        calibration: { availability: "weekday evenings" },
        freeText: [],
        conciergeMessageIds: [],
      };
      const result = inferFromEvidence(evidence);

      expect(result.traits.availability_pattern).toEqual({
        value: "weekday_evenings",
        confidence: 0.5,
      });
      expect(result.insights).toContain("Prefers coordinated weekday evenings.");
    });
  });

  describe("Calibration Rules", () => {
    it("should infer distance flexibility from calibration distanceFlex", () => {
      const evidence = {
        intake: {},
        calibration: { distanceFlex: "30 miles" },
        freeText: [],
        conciergeMessageIds: [],
      };
      const result = inferFromEvidence(evidence);

      expect(result.traits.distance_flexibility_miles).toEqual({
        value: 30,
        confidence: 0.6, // 0.5 + 0.1
      });
      expect(result.traits.distance_flex).toEqual({
        value: 30,
        confidence: 0.6, // 0.5 + 0.1
      });
    });

    it("should infer relocation openness from calibration openness", () => {
      const evidence = {
        intake: {},
        calibration: { openness: "relocating next year" },
        freeText: [],
        conciergeMessageIds: [],
      };
      const result = inferFromEvidence(evidence);

      expect(result.traits.relocation_openness).toEqual({
        value: "future_relocation",
        confidence: 0.65,
      });
      expect(result.insights).toContain("Willing to relocate when the fit is right.");
    });
  });

  describe("Intake Calibration Overrides", () => {
    it("should apply intake overrides over normal rules", () => {
      const evidence = {
        intake: {
          distanceFlex: "100",
          smoking: "social",
          relationshipIntent: "friendship",
        },
        calibration: {},
        freeText: [],
        conciergeMessageIds: [],
      };
      const result = inferFromEvidence(evidence);

      expect(result.traits.distance_flex).toEqual({
        value: 100,
        confidence: 0.92,
      });
      expect(result.traits.smoking_preference).toEqual({
        value: "social",
        confidence: 0.92,
      });
      expect(result.traits.smoking).toEqual({
        value: "sometimes",
        confidence: 0.92,
      });
      expect(result.traits.relationship_intent).toEqual({
        value: "friendship_first",
        confidence: 0.92,
      });
    });
  });

  describe("Insights Max Size and Deduplication", () => {
    it("should deduplicate insights and limit to MAX_INSIGHTS (3)", () => {
      const evidence = {
        intake: {
          relationshipIntent: "looking for something serious", // 1
          maxDistanceMiles: 50, // 2
          weekendAvailability: "Saturday morning", // 3
          smoking: "never", // 4
        },
        calibration: {
          openness: "relocating next year", // 5
        },
        freeText: [],
        conciergeMessageIds: [],
      };
      const result = inferFromEvidence(evidence);

      expect(result.insights.length).toBe(3);
      // It pushes in order: intent, lifestyle(smoking), distance, availability, calibration
      // 1. "Focused on long-term alignment."
      // 2. "Prefers non-smoking matches."
      // 3. "Comfortable meeting within ~50 miles."
      expect(result.insights).toEqual([
        "Focused on long-term alignment.",
        "Prefers non-smoking matches.",
        "Comfortable meeting within ~50 miles.",
      ]);
    });

    it("should deduplicate case-insensitive matching insights", () => {
      const evidence = {
        intake: {
          relationshipIntent: "looking for something serious", // Focused on long-term alignment.
        },
        calibration: {},
        freeText: [],
        conciergeMessageIds: [],
      };

      const result = inferFromEvidence(evidence);
      expect(result.insights.length).toBe(1);
      expect(result.insights[0]).toBe("Focused on long-term alignment.");
    });
  });
});
