import { describe, it, expect } from "vitest";
import { buildCompatibilityVector } from "./compatibility";
import type { RcfaScoringKey } from "./types";

describe("rcfa compatibility", () => {
  const scoringKey: RcfaScoringKey = {
    constructs: [
      { id: "ES", name: "Emotional Stability" },
      { id: "ER", name: "Emotion Regulation" },
      { id: "CR", name: "Conflict Repair" },
      { id: "AG", name: "Agreeableness" },
      { id: "CO", name: "Conscientiousness" },
      { id: "AA", name: "Attachment Anxiety" },
      { id: "AV", name: "Attachment Avoidance" },
      { id: "ACP", name: "Commitment Orientation" },
      { id: "EM", name: "Empathy" },
      { id: "TF", name: "Trust" },
    ],
    item_map: {},
    forms: { quick: { items: [] }, full: { items: [] } },
  };

  it("returns a vector with multiple dimensions", () => {
    const result = buildCompatibilityVector(
      scoringKey,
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
