import { describe, expect, it } from "vitest";

import { buildLaunchGateNextPath, getGateHintMessage, getLaunchGateVariant } from "./launchGateUtils";

describe("launchGateUtils", () => {
  it("returns landing variant when src is landing", () => {
    expect(getLaunchGateVariant("landing")).toBe("landing");
  });

  it("returns default variant for other sources", () => {
    expect(getLaunchGateVariant(null)).toBe("default");
    expect(getLaunchGateVariant("email")).toBe("default");
  });

  it("returns a hint for in-pilot gate signals", () => {
    expect(getGateHintMessage("in_pilot")).toContain("confirm");
    expect(getGateHintMessage("zip_in_pilot")).toContain("confirm");
    expect(getGateHintMessage("unknown")).toBeNull();
  });

  it("builds the next path with callbackUrl preference", () => {
    expect(buildLaunchGateNextPath({ src: null, callbackUrl: "/dashboard" })).toBe("/dashboard");
    expect(buildLaunchGateNextPath({ src: "landing", callbackUrl: "https://verami.app" })).toBe("/intake/account?src=landing");
  });

  it("builds intake start path when no callbackUrl is provided", () => {
    expect(buildLaunchGateNextPath({ src: "landing", callbackUrl: null })).toBe("/intake/account?src=landing");
    expect(buildLaunchGateNextPath({ src: null, callbackUrl: null })).toBe("/intake/account");
  });
});
