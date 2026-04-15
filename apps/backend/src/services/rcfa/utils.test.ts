import { describe, expect, it } from "vitest";

import { ensureSpacing } from "./utils";

describe("ensureSpacing", () => {
  it("keeps iterating until all inconsistency pairs meet the minimum gap", () => {
    const order = ["A", "B", "C", "D", "E", "F", "G"];
    const result = ensureSpacing(
      order,
      [
        { a: "A", b: "C" },
        { a: "C", b: "E" },
      ],
      3,
    );

    expect(result.indexOf("C") - result.indexOf("A")).toBeGreaterThanOrEqual(3);
    expect(result.indexOf("E") - result.indexOf("C")).toBeGreaterThanOrEqual(3);
  });
});
