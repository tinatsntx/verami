import { describe, it, expect } from "vitest";
import {
  buildCompatibilityVector,
  buildRcfaCompatibilityCacheVersion,
  RCFA_COMPATIBILITY_ALGORITHM_VERSION,
} from "./compatibility";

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

const FOUNDATIONAL_IDS = ["direction_pacing", "structure_exclusivity", "family_plans", "lifestyle_rhythm"];

describe("rcfa compatibility", () => {
  it("marks every foundational dimension UNKNOWN when neither member has stated preferences", () => {
    const withEmpty = buildCompatibilityVector(makeProfile({}), makeProfile({}));
    const withNull = buildCompatibilityVector(
      { ...makeProfile(), preferenceProfile: null },
      { ...makeProfile(), preferenceProfile: null },
    );

    for (const result of [withEmpty, withNull]) {
      const foundational = result.vector.filter((entry) => entry.type === "FOUNDATIONAL");
      expect(foundational.map((entry) => entry.id)).toEqual(FOUNDATIONAL_IDS);
      foundational.forEach((entry) => {
        expect(entry.status).toBe("UNKNOWN");
        expect(entry.explanation).toBe(`${entry.label} needs more info.`);
      });
      expect(result.foundationalFit).toEqual({ mismatches: [], notes: [] });
      const processStatuses = result.vector
        .filter((entry) => entry.type === "PROCESS")
        .map((entry) => entry.status);
      expect(processStatuses).toEqual(["STRONG", "STRONG", "STRONG", "STRONG", "STRONG"]);
    }
  });

  it("keeps foundational dimensions UNKNOWN when only one member has stated preferences", () => {
    const stated = {
      relationship_goal: "A committed long‑term relationship",
      relationship_structure: "Prefer monogamy",
      kids_preference: "I want kids",
      cohabitation_preference: "Living together",
      communication_frequency_preference: "Daily",
    };
    for (const [profileA, profileB] of [
      [makeProfile(stated), makeProfile({})],
      [makeProfile({}), makeProfile(stated)],
    ]) {
      const result = buildCompatibilityVector(profileA, profileB);
      result.vector
        .filter((entry) => entry.type === "FOUNDATIONAL")
        .forEach((entry) => {
          expect(entry.status).toBe("UNKNOWN");
          expect(entry.explanation).toBe(`${entry.label} needs more info.`);
        });
      expect(result.foundationalFit.mismatches).toEqual([]);
    }
  });

  it("uses match/diff counting once at least one input is comparable", () => {
    const base = {
      kids_preference: "I want kids",
      cohabitation_preference: "Living together",
      social_rhythm_preference: "A mix of together time and independent time",
      communication_frequency_preference: "Daily",
      long_distance_openness: "Open if there is a clear plan",
      future_talk_timing: "Within the first month",
    };
    const statusFor = (other: Record<string, string>, id: string) =>
      buildCompatibilityVector(makeProfile(base), makeProfile({ ...base, ...other })).vector.find(
        (entry) => entry.id === id,
      )?.status;

    expect(statusFor({}, "family_plans")).toBe("STRONG");
    expect(statusFor({}, "lifestyle_rhythm")).toBe("STRONG");
    expect(statusFor({ cohabitation_preference: "Living apart" }, "lifestyle_rhythm")).toBe("GOOD");
    expect(
      statusFor(
        { cohabitation_preference: "Living apart", communication_frequency_preference: "A few times a week" },
        "lifestyle_rhythm",
      ),
    ).toBe("MIXED");
    expect(
      statusFor(
        {
          cohabitation_preference: "Living apart",
          communication_frequency_preference: "A few times a week",
          long_distance_openness: "Not open",
        },
        "lifestyle_rhythm",
      ),
    ).toBe("WATCH");
    // Only one comparable input is enough to leave UNKNOWN.
    const partial = buildCompatibilityVector(
      makeProfile({ communication_frequency_preference: "Daily" }),
      makeProfile({ communication_frequency_preference: "Daily", cohabitation_preference: "Living apart" }),
    );
    expect(partial.vector.find((entry) => entry.id === "lifestyle_rhythm")?.status).toBe("STRONG");
  });

  it("still flags kids, structure and goal deal-breakers from explicit preferences", () => {
    const result = buildCompatibilityVector(
      makeProfile({
        kids_preference: "I want kids",
        relationship_structure: "Prefer monogamy",
        relationship_goal: "Something casual",
      }),
      makeProfile({
        kids_preference: "I don’t want kids",
        relationship_structure: "Prefer consensual non‑monogamy",
        relationship_goal: "A committed long‑term relationship",
      }),
    );

    expect(result.foundationalFit.mismatches).toEqual([
      "Kids preference mismatch",
      "Relationship structure mismatch",
      "Relationship goal mismatch",
    ]);
    expect(result.foundationalFit.notes).toEqual(["Some explicit preferences do not align."]);
  });

  it("gives no foundational credit beyond the UNKNOWN convention when preferences are empty", () => {
    const result = buildCompatibilityVector(makeProfile({}), makeProfile({}));
    // 4 foundational UNKNOWN (0.5 each) + 5 process STRONG (3 each).
    expect(result.rankValue).toBe(4 * 0.5 + 5 * 3);
    expect(result.eligibleForRanking).toBe(true);
  });

  it("versions the compatibility cache key so results from older logic are not reused", () => {
    const version = buildRcfaCompatibilityCacheVersion([
      { id: "result-b", userId: "user-b" },
      { id: "result-a", userId: "user-a" },
    ]);

    expect(version).toBe(`rcfa_v1:${RCFA_COMPATIBILITY_ALGORITHM_VERSION}:result-a:result-b`);
    // Pre-fix entries were written as `rcfa_v1:<resultIdA>:<resultIdB>`.
    expect(version).not.toBe("rcfa_v1:result-a:result-b");
    expect(RCFA_COMPATIBILITY_ALGORITHM_VERSION).not.toBe("");
  });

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
