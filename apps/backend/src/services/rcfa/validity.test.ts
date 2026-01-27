import { describe, it, expect } from "vitest";
import { evaluateValidity } from "./validity";
import type { RcfaParticipantView, RcfaScoringKey } from "./types";

describe("rcfa validity", () => {
  const participantView: RcfaParticipantView = { modules: [] };
  const scoringKey: RcfaScoringKey = {
    constructs: [],
    item_map: {
      Q045: { format: "likert5_attention_check" },
      Q046: { format: "likert5_attention_check" },
    },
    validity_scales: {
      attention_checks: {
        rules: [
          { id: "Q045", correct_response: "Agree" },
          { id: "Q046", correct_response: "Strongly disagree" },
        ],
      },
      inconsistency_index: { pairs: [] },
    },
    forms: { quick: { items: ["Q045", "Q046"] }, full: { items: [] } },
  };

  it("flags failed attention checks", () => {
    const report = evaluateValidity(
      scoringKey,
      participantView,
      [
        { itemId: "Q045", payload: { value: 1 } },
        { itemId: "Q046", payload: { value: 5 } },
      ],
      1500,
      3000,
    );
    expect(report.attentionFailed.length).toBe(2);
    expect(report.dataQualityScore).toBeLessThan(100);
  });
});
