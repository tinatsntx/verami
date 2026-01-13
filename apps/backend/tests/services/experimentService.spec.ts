import { describe, expect, it, vi } from "vitest";

vi.mock("../../src/db/prisma", () => {
  return { prisma: {} };
});

import { normalizeAllocation, pickVariant } from "../../src/services/experimentService";

describe("experimentService", () => {
  it("normalizes allocation inputs", () => {
    const normalized = normalizeAllocation({ control: 0.9, spark: 0.1 }).sort((a, b) =>
      a.variant.localeCompare(b.variant),
    );

    expect(normalized).toEqual([
      { variant: "control", weight: 0.9 },
      { variant: "spark", weight: 0.1 },
    ]);

    const normalizedArray = normalizeAllocation([
      { variant: "holdout", weight: 0.05 },
      { name: "spark", weight: 0.95 },
    ]);

    expect(normalizedArray).toEqual([
      { variant: "holdout", weight: 0.05 },
      { variant: "spark", weight: 0.95 },
    ]);
  });

  it("picks stable variants and honors weights", () => {
    const allocation = [
      { variant: "control", weight: 1 },
      { variant: "spark", weight: 1 },
    ];
    const first = pickVariant("match_ranker_v1", "user-123", allocation);
    const second = pickVariant("match_ranker_v1", "user-123", allocation);

    expect(second).toBe(first);

    const single = pickVariant("match_ranker_v1", "user-999", [{ variant: "spark", weight: 1 }]);
    expect(single).toBe("spark");
  });
});
