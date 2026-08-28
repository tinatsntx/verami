import { describe, it, expect } from "vitest";
import { buildCompatibilityVector } from "./compatibility";

function makeProfile(
  preferenceProfile: Record<string, string | null> = {},
  interpretability: "INTERPRETABLE" | "CAUTION" | "NOT_INTERPRETABLE" = "INTERPRETABLE",
) {
  return {
    userId: "user",
    constructScores: {
      ES: { score: 4, count: 1, uncertainty: 1 },
      ER: { score: 4, count: 1, uncertainty: 1 },
      CR: { score: 4, count: 1, uncertainty: 1 },
      AG: { score: 4, count: 1, uncertainty: 1 },
      CO: { score: 4, count: 1, uncertainty: 1 },
      AA: { score: 2, count: 1, uncertainty: 1 },
      AV: { score: 2, count: 1, uncertainty: 1 },
      ACP: { score: 3, count: 1, uncertainty: 1 },
      EM: { score: 4, count: 1, uncertainty: 1 },
      TF: { score: 4, count: 1, uncertainty: 1 },
    },
    preferenceProfile,
    validity: {
      attentionFailed: [],
      impressionManagement: "none" as const,
      inconsistencyPairs: [],
      responsePatternFlags: [],
      speedingFlag: false,
      dataQualityScore: 95,
      interpretability,
      flags: [],
    },
  };
}

describe("rcfa compatibility", () => {
  it("returns a vector with multiple dimensions", () => {
    const result = buildCompatibilityVector(makeProfile(), makeProfile());

    expect(result.vector.length).toBeGreaterThanOrEqual(6);
    expect(result.foundationalFit).toBeDefined();
  });

  it("suppresses all compatibility output when either profile is not interpretable", () => {
    const result = buildCompatibilityVector(
      makeProfile({ kids_preference: "I want kids" }),
      makeProfile({ kids_preference: "I don’t want kids" }, "NOT_INTERPRETABLE"),
    );

    expect(result).toEqual({
      vector: [],
      foundationalFit: { mismatches: [], notes: [] },
      rankValue: null,
      eligibleForRanking: false,
    });
  });

  it("uses the shipped RCFA preference keys and values for explicit mismatch detection", () => {
    const result = buildCompatibilityVector(
      makeProfile({
        kids_preference: "I want kids",
        relationship_structure: "Prefer monogamy",
      }),
      makeProfile({
        kids_preference: "I don’t want kids",
        relationship_structure: "Prefer consensual non‑monogamy",
      }),
    );

    expect(result.foundationalFit.mismatches).toContain("Kids preference mismatch");
    expect(result.foundationalFit.mismatches).toContain("Relationship structure mismatch");
    expect(result.vector.find((entry) => entry.id === "family_plans")?.status).toBe("GOOD");
  });

  it("treats flexible relationship goals as non-deal-breakers", () => {
    const result = buildCompatibilityVector(
      makeProfile({
        relationship_goal: "Open to casual or long‑term, depending on the connection",
      }),
      makeProfile({
        relationship_goal: "A committed long‑term relationship",
      }),
    );

    expect(result.foundationalFit.mismatches).not.toContain("Relationship goal mismatch");
  });

  it("maps current foundational preference variable names when computing vector statuses", () => {
    const result = buildCompatibilityVector(
      makeProfile({
        relationship_goal: "A committed long‑term relationship",
        exclusivity_timeline: "Quickly (within a few weeks)",
        future_talk_timing: "Within the first month",
        cohabitation_preference: "Living together",
        social_rhythm_preference: "A mix of together time and independent time",
        communication_frequency_preference: "Daily",
        long_distance_openness: "Open if there is a clear plan",
      }),
      makeProfile({
        relationship_goal: "A committed long‑term relationship",
        exclusivity_timeline: "Later (3+ months)",
        future_talk_timing: "Within the first month",
        cohabitation_preference: "Living together",
        social_rhythm_preference: "A mix of together time and independent time",
        communication_frequency_preference: "Daily",
        long_distance_openness: "Open if there is a clear plan",
      }),
    );

    expect(result.vector.find((entry) => entry.id === "direction_pacing")?.status).toBe("GOOD");
  });
});
