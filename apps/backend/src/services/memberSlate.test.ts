import { describe, expect, it } from "vitest";

import { sanitizeMemberProfilerMeta, sanitizeMemberSlate } from "./memberSlate";

describe("member slate disclosure boundary", () => {
  it("keeps neutral explanations while removing scalar and ranking internals", () => {
    const [card] = sanitizeMemberSlate([
      {
        id: "candidate-1",
        displayName: "Ari",
        summary: "Likes easy first dates.",
        score: 0.93,
        extras: {
          reciprocal: 0.93,
          userLikes: 0.88,
          fairnessPenalty: 0.1,
          distanceMiles: 7,
          reasons: ["Similar pacing", "Shared stated preferences"],
        },
      },
    ]);

    expect(card).toEqual({
      id: "candidate-1",
      displayName: "Ari",
      summary: "Likes easy first dates.",
      distanceMiles: 7,
      whyYoureSeeingThis: ["Similar pacing", "Shared stated preferences"],
    });
    expect(card).not.toHaveProperty("score");
    expect(card).not.toHaveProperty("extras");
  });

  it("removes reciprocal, fairness, trait-vector, and risk metadata", () => {
    expect(
      sanitizeMemberProfilerMeta({
        confidence: 0.81,
        askedQuestions: ["one", "two"],
        flowClosed: true,
        stopReason: "confidence_target_met",
        topReciprocal: 0.92,
        infoGain: 0.11,
        fairness: { exposure_gini: 0.2 },
        traits: { hidden: 1 },
        risk: { score: 1 },
      }),
    ).toEqual({
      confidence: 0.81,
      askedQuestions: 2,
      flowClosed: true,
      stopReason: "confidence_target_met",
    });
  });
});
