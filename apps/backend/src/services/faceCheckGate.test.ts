import { describe, expect, it } from "vitest";

import { isFaceCheckRequiredFor } from "./faceCheck";

describe("Face Check boundary modes", () => {
  it.each([
    ["matching", "off", false],
    ["messaging", "off", false],
    ["matching", "optional", false],
    ["messaging", "optional", false],
    ["matching", "required_for_matching", true],
    ["messaging", "required_for_matching", false],
    ["matching", "required_for_messaging", false],
    ["messaging", "required_for_messaging", true],
  ] as const)("scope %s with mode %s returns %s", (scope, mode, required) => {
    expect(isFaceCheckRequiredFor(scope, mode)).toBe(required);
  });
});
