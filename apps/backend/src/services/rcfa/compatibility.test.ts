import { describe, it, expect } from "vitest";
import { buildCompatibilityVector } from "./compatibility";
describe("rcfa compatibility", () => {
  it("returns a vector with multiple dimensions", () => {
    const result = buildCompatibilityVector(
      {
        userId: "a",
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
        preferenceProfile: {},
        validity: {
          attentionFailed: [],
          impressionManagement: "none",
          inconsistencyPairs: [],
          responsePatternFlags: [],
          speedingFlag: false,
          dataQualityScore: 95,
          interpretability: "INTERPRETABLE",
          flags: [],
        },
      },
      {
        userId: "b",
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
        preferenceProfile: {},
        validity: {
          attentionFailed: [],
          impressionManagement: "none",
          inconsistencyPairs: [],
          responsePatternFlags: [],
          speedingFlag: false,
          dataQualityScore: 95,
          interpretability: "INTERPRETABLE",
          flags: [],
        },
      },
    );

    expect(result.vector.length).toBeGreaterThanOrEqual(6);
    expect(result.foundationalFit).toBeDefined();
  });
});
