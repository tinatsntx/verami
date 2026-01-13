import { describe, expect, it } from "vitest";

import {
  extractEmailDomain,
  generateVerificationToken,
  hashToken,
  isPublicEmailDomain,
  normalizeDomain
} from "./credentialClaims";

describe("credential claim helpers", () => {
  it("normalizes domains", () => {
    expect(normalizeDomain("Example.com")).toBe("example.com");
    expect(normalizeDomain("https://Example.com/path")).toBe("example.com");
    expect(normalizeDomain("@Example.com")).toBe("example.com");
    expect(normalizeDomain("not a domain")).toBe(null);
  });

  it("extracts email domains", () => {
    expect(extractEmailDomain("user@Example.com")).toBe("example.com");
    expect(extractEmailDomain("invalid-email")).toBe(null);
  });

  it("flags public email providers", () => {
    expect(isPublicEmailDomain("gmail.com")).toBe(true);
    expect(isPublicEmailDomain("example.edu")).toBe(false);
  });

  it("generates hashed verification tokens", () => {
    const now = new Date("2026-01-20T00:00:00Z");
    const { token, tokenHash, expiresAt } = generateVerificationToken(now);
    expect(token).toBeTruthy();
    expect(tokenHash).toBe(hashToken(token));
    expect(expiresAt.getTime()).toBeGreaterThan(now.getTime());
  });
});
