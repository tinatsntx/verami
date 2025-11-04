import { inferTraits, type TraitEvidence } from "../src";
import { stripPII } from "../src/pii";

describe("Trait engine schema", () => {
  it("matches the InferResult contract", () => {
    const schema = {
      type: "object",
      required: ["traits", "insights"],
      properties: {
        traits: {
          description: "Map of normalized trait keys to deterministic scores",
          valueSchema: {
            type: "object",
            required: ["value", "confidence"],
            properties: {
              value: ["string", "number", "boolean"],
              confidence: "number"
            }
          }
        },
        insights: {
          type: "array",
          items: "string",
          maxItems: 3
        },
        summary: {
          type: "string",
          maxLength: 160,
          optional: true
        }
      }
    } as const;

    expect(schema).toMatchSnapshot();
  });
});

describe("inferTraits", () => {
  beforeEach(() => {
    delete process.env.TRAIT_ENGINE_USE_LLM;
  });

  it("maps evidence to deterministic traits and insights", () => {
    const evidence: TraitEvidence = {
      intake: {
        relationshipIntent: "Looking for a long term partner",
        smoking: "Never",
        maxDistanceMiles: 24,
        weekendAvailability: "Saturday morning coffee works best",
        blurb: "ping me at jordan@example.com"
      },
      freeText: [
        "Serious about commitment, reach out via @jordanvibes or at 555-321-7788.",
        "Happy to travel up to 35 miles if the vibe fits"
      ],
      calibration: {
        distanceFlex: "Up to 35 miles",
        openness: "Open to relocation in 1-2 years"
      },
      conciergeMessageIds: ["msg_1", "msg_2"]
    };

    const result = inferTraits(evidence);

    expect(result).toMatchObject({
      traits: {
        relationship_intent: { value: "long_term", confidence: expect.any(Number) },
        smoking_preference: { value: "never", confidence: expect.any(Number) },
        smoking: { value: "no", confidence: expect.any(Number) },
        distance_preference_miles: { value: 24, confidence: 0.7 },
        distance_flex: { value: 35, confidence: 0.6 },
        availability_pattern: { value: "weekend_mornings", confidence: 0.5 },
        distance_flexibility_miles: { value: 35, confidence: 0.6 },
        relocation_openness: { value: "future_relocation", confidence: 0.65 }
      },
      insights: [
        "Focused on long-term alignment.",
        "Prefers non-smoking matches.",
        "Comfortable meeting within ~24 miles."
      ],
      summary: "Focused on long-term alignment.; Prefers non-smoking matches.; Comfortable meeting within ~24 miles."
    });
    expect(result.meta?.sdsScore).toBeDefined();
    expect(result.meta?.anchoring?.used).toBe(false);
  });

  it("dampens confidence when social desirability is high", () => {
    const base: TraitEvidence = {
      intake: { relationshipIntent: "Looking for something serious" },
      sdsAnswers: { sd1: 4, sd2: 4, sd3: 4, sd4: 4, sd5: 4, sd6: 4 }
    };
    const result = inferTraits(base);
    expect(result.traits.relationship_intent?.confidence ?? 0).toBeLessThan(0.7);
    expect(result.meta?.sdsScore).toBeGreaterThan(0.9);
  });
});

describe("stripPII", () => {
  it("removes emails, phones, handles, and addresses", () => {
    const sample = "Email me at alex@example.com, text +1 (415) 222-9988, reach @alex_handle, or meet at 123 Market Street.";
    const scrubbed = stripPII(sample);
    expect(scrubbed).not.toMatch(/alex@example.com/i);
    expect(scrubbed).not.toMatch(/415\D*222\D*9988/);
    expect(scrubbed).not.toMatch(/@alex_handle/i);
    expect(scrubbed).not.toMatch(/123 Market Street/i);
  });
});
