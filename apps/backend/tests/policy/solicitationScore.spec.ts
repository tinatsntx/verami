import { describe, expect, it } from "vitest";

import { scoreSolicitation } from "../../src/policy/solicitationScore";

describe("solicitation scoring", () => {
  it("flags call-to-action language as soft friction", () => {
    const result = scoreSolicitation({
      bio: null,
      outboundDomains: [],
      messages: [{ text: "We should book a call this week.", createdAt: new Date() }]
    });

    expect(result.score).toBeGreaterThanOrEqual(0.4);
    expect(result.score).toBeLessThan(0.7);
    expect(result.reasons).toContain("call_to_action");
  });

  it("flags link farm domains as high intent", () => {
    const result = scoreSolicitation({
      bio: "Find me at linktr.ee/hello",
      outboundDomains: ["linktr.ee"],
      messages: []
    });

    expect(result.score).toBeGreaterThanOrEqual(0.7);
    expect(result.reasons).toContain("link_farm_domain");
  });

  it("does not flag neutral text", () => {
    const result = scoreSolicitation({
      bio: "Coffee, hikes, and live music.",
      outboundDomains: [],
      messages: [{ text: "How was your weekend?", createdAt: new Date() }]
    });

    expect(result.score).toBeLessThan(0.4);
  });
});
