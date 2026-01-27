import { describe, it, expect } from "vitest";
import { scoreResponses } from "./scoring";
import type { RcfaParticipantView, RcfaScoringKey } from "./types";

describe("rcfa scoring", () => {
  const participantView: RcfaParticipantView = { modules: [] };
  const scoringKey: RcfaScoringKey = {
    constructs: [
      { id: "ES", name: "Emotional Stability" },
    ],
    item_map: {
      Q001: { format: "likert5", construct: "ES" },
      Q002: { format: "likert5", construct: "ES", reverse: true },
    },
    forms: { quick: { items: ["Q001", "Q002"] }, full: { items: [] } },
  };

  it("scores likert and reverse keyed items", () => {
    const result = scoreResponses(scoringKey, participantView, [
      { itemId: "Q001", payload: { value: 5 } },
      { itemId: "Q002", payload: { value: 5 } },
    ]);
    const score = result.constructScores.ES.score;
    expect(score).toBeGreaterThan(2.9);
    expect(score).toBeLessThan(3.1);
  });
});
