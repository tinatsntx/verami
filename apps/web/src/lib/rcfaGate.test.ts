import { describe, expect, it } from "vitest";

import { hasCompletedRcfa } from "./rcfaGate";

describe("hasCompletedRcfa", () => {
  it("returns false when there is no RCFA payload", () => {
    expect(hasCompletedRcfa(null)).toBe(false);
    expect(hasCompletedRcfa(undefined)).toBe(false);
    expect(hasCompletedRcfa("invalid")).toBe(false);
  });

  it("returns true when completedAt is present", () => {
    expect(hasCompletedRcfa({ completedAt: "2026-02-17T00:00:00.000Z" })).toBe(true);
  });

  it("returns true when useStatus is present", () => {
    expect(hasCompletedRcfa({ useStatus: "INTERPRETABLE" })).toBe(true);
  });

  it("returns true when interpretability is present", () => {
    expect(hasCompletedRcfa({ interpretability: "CAUTION" })).toBe(true);
  });
});
