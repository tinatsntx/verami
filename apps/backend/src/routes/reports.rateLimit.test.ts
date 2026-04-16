import { describe, expect, it } from "vitest";

import { reportRateLimitKey } from "./reports";

describe("reportRateLimitKey", () => {
  it("uses the authenticated user id when present", () => {
    expect(reportRateLimitKey({ user: { id: "user-123" }, ip: "203.0.113.10" })).toBe("user:user-123");
  });

  it("falls back to the client ip when the request is anonymous", () => {
    expect(reportRateLimitKey({ ip: "203.0.113.10" })).toBe("203.0.113.10");
  });
});
