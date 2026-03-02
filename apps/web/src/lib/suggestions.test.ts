import { describe, expect, it } from "vitest";

import {
  buildConvoStarters,
  buildConversationPromptAnswers,
  buildDraftOptions,
  buildSuggestedNextMessage,
  buildWhyThisMatchBullets,
} from "./suggestions";

describe("suggestions", () => {
  it("builds why-this-match bullets with deterministic overlap and fallbacks", () => {
    const bullets = buildWhyThisMatchBullets(
      {
        relationshipIntent: "long_term",
        values: ["Playfulness", "Kindness"],
        interests: ["Live music", "Weekend trips"],
        distanceKm: 24,
      },
      {
        relationshipIntent: "long_term",
        values: ["Kindness", "Adventure"],
        interests: ["Live music", "Hiking"],
      },
    );

    expect(bullets.length).toBeGreaterThanOrEqual(3);
    expect(bullets.length).toBeLessThanOrEqual(4);
    expect(bullets.some((item) => item.includes("Live music"))).toBe(true);
    expect(bullets.some((item) => item.includes("Kindness"))).toBe(true);
  });

  it("builds convo starters even when fields are missing", () => {
    const starters = buildConvoStarters({
      matchName: "Ari",
      interests: [],
      values: [],
      lastMessage: null,
    });

    expect(starters.length).toBeGreaterThanOrEqual(3);
    expect(starters[0]).toContain("Opening move");
  });

  it("creates three draft options and rotates by seed", () => {
    const request = {
      goal: "make_plan" as const,
      tone: "warm" as const,
      length: "short" as const,
      includeQuestion: true,
      matchName: "Jordan",
      interest: "live music",
      seed: 0,
    };

    const first = buildDraftOptions(request);
    const second = buildDraftOptions({ ...request, seed: 1 });
    expect(first).toHaveLength(3);
    expect(second).toHaveLength(3);
    expect(first[0]).not.toEqual(second[0]);
  });

  it("returns suggested next message from starter output", () => {
    const message = buildSuggestedNextMessage({
      matchName: "Taylor",
      interests: ["live music"],
      values: ["kindness"],
      lastMessage: "Hey there",
    });

    expect(message).toContain("Taylor");
    expect(message.endsWith("?")).toBe(true);
  });

  it("builds prompt answers from interests, values, and dealbreakers", () => {
    const prompts = buildConversationPromptAnswers({
      interests: ["live music", "weekend trips"],
      values: ["playfulness", "adventure"],
      dealbreakers: ["non-communicator"],
    });

    expect(prompts.weekend).toContain("live music");
    expect(prompts.greenFlags).toContain("communication");
  });
});
