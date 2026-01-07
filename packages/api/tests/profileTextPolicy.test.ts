import { describe, expect, test } from "vitest";
import { validateProfileText } from "../src/policy/profileTextPolicy";

describe("profile text policy", () => {
  test("rejects LinkedIn links", () => {
    const result = validateProfileText("Find me on linkedin.com/in/example");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.violation.details.rule).toBe("NO_LINKEDIN");
    }
  });

  test("rejects recruiting language", () => {
    const result = validateProfileText("Open to referrals and sharing my resume.");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.violation.details.rule).toBe("NO_JOB_SOLICITATION_LANGUAGE");
    }
  });

  test("allows neutral profile copy", () => {
    const result = validateProfileText("Love coffee walks and live music.");
    expect(result.ok).toBe(true);
  });
});
