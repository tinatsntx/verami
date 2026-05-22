import { afterEach, describe, expect, it } from "vitest";

import { agentTestExports } from "./agentPersonas";

describe("agent personas risk and suggestion helpers", () => {
  afterEach(() => {
    delete process.env.LINK_INTERSTITIAL_ALLOWLIST_DOMAINS;
  });

  it("allows recognized Verami links without exposing a numeric score", () => {
    const result = agentTestExports.assessRisk({
      action: "message",
      text: "Here is the plan: https://verami.app/dashboard/messages",
    });

    expect(result).toEqual({ decision: "allow", reasons: [], remediations: [] });
    expect(result).not.toHaveProperty("score");
  });

  it("challenges short links and off-platform contact requests", () => {
    const result = agentTestExports.assessRisk({
      action: "message",
      text: "Text me on WhatsApp and open https://bit.ly/meet-now",
    });

    expect(result.decision).toBe("challenge");
    expect(result.reasons).toContain("external_short_link");
    expect(result.reasons).toContain("off_platform_contact_request");
    expect(result).not.toHaveProperty("score");
  });

  it("blocks payment requests that include an external link", () => {
    const result = agentTestExports.assessRisk({
      action: "message",
      text: "Send money by Venmo here: https://example.com/pay",
    });

    expect(result.decision).toBe("block");
    expect(result.reasons).toContain("payment_or_money_request");
  });

  it("keeps Concierge surfaces off unless the mode explicitly permits them", () => {
    expect(agentTestExports.modeAllowsSurface("off", "discovery")).toBe(false);
    expect(agentTestExports.modeAllowsSurface("discovery", "discovery")).toBe(true);
    expect(agentTestExports.modeAllowsSurface("inbox", "discovery")).toBe(false);
    expect(agentTestExports.modeAllowsSurface("all", "inbox")).toBe(true);
  });
});
