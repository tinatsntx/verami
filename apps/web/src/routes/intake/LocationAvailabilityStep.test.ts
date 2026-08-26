import { describe, expect, it } from "vitest";

import { normalizeStateFromGeo } from "./LocationAvailabilityStep";

describe("normalizeStateFromGeo", () => {
  it("canonicalizes Texas geocoder regions to TX", () => {
    expect(normalizeStateFromGeo("Texas")).toBe("TX");
    expect(normalizeStateFromGeo("TX.")).toBe("TX");
  });

  it("preserves a non-empty region when it is not a known abbreviation", () => {
    expect(normalizeStateFromGeo("Ontario")).toBe("Ontario");
    expect(normalizeStateFromGeo(" ")).toBeNull();
  });
});
