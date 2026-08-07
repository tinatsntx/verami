import { describe, expect, it } from "vitest";

import { resolveSelfieReturnUrl } from "./SelfieCapturePage";

describe("resolveSelfieReturnUrl", () => {
  const origin = "https://app.verami.test";
  const fallback = `${origin}/intake/media`;

  it("allows a same-origin relative destination", () => {
    expect(resolveSelfieReturnUrl("/dashboard/verification?from=selfie#status", origin)).toBe(
      `${origin}/dashboard/verification?from=selfie#status`,
    );
  });

  it.each([
    "https://evil.example/capture-complete",
    "https://app.verami.test/dashboard/verification",
    "//evil.example/capture-complete",
    "/\\evil.example/capture-complete",
    "javascript:alert(1)",
    "dashboard/verification",
  ])("rejects non-relative or cross-origin destination %s", (candidate) => {
    expect(resolveSelfieReturnUrl(candidate, origin)).toBe(fallback);
  });

  it("uses the intake media fallback when no destination is provided", () => {
    expect(resolveSelfieReturnUrl(null, origin)).toBe(fallback);
  });
});
