import { describe, it, expect } from "vitest";
import { issueCsrfToken, verifyCsrfToken } from "../src/lib/csrf";

describe("CSRF Token Utilities", () => {
  describe("issueCsrfToken", () => {
    it("should issue a valid token object with correct format", () => {
      const result = issueCsrfToken("user123", "nonce456");
      expect(result).toHaveProperty("token", "nonce456");
      expect(result).toHaveProperty("signature");
      expect(typeof result.signature).toBe("string");
      expect(result.signature.length).toBeGreaterThan(0);
    });

    it("should generate different signatures for different users with same nonce", () => {
      const result1 = issueCsrfToken("user1", "samenonce");
      const result2 = issueCsrfToken("user2", "samenonce");
      expect(result1.signature).not.toBe(result2.signature);
    });

    it("should generate different signatures for same user with different nonces", () => {
      const result1 = issueCsrfToken("user123", "nonce1");
      const result2 = issueCsrfToken("user123", "nonce2");
      expect(result1.signature).not.toBe(result2.signature);
    });
  });

  describe("verifyCsrfToken", () => {
    it("should verify a correctly issued token", () => {
      const { token, signature } = issueCsrfToken("user123", "nonce456");
      expect(verifyCsrfToken("user123", token, signature)).toBe(true);
    });

    it("should reject if userId is missing", () => {
      const { token, signature } = issueCsrfToken("user123", "nonce456");
      expect(verifyCsrfToken("", token, signature)).toBe(false);
    });

    it("should reject if token is missing", () => {
      const { signature } = issueCsrfToken("user123", "nonce456");
      expect(verifyCsrfToken("user123", undefined, signature)).toBe(false);
      expect(verifyCsrfToken("user123", "", signature)).toBe(false);
    });

    it("should reject if signature is missing", () => {
      const { token } = issueCsrfToken("user123", "nonce456");
      expect(verifyCsrfToken("user123", token, undefined)).toBe(false);
      expect(verifyCsrfToken("user123", token, "")).toBe(false);
    });

    it("should reject if signature length is different", () => {
      const { token, signature } = issueCsrfToken("user123", "nonce456");
      expect(verifyCsrfToken("user123", token, signature + "a")).toBe(false);
      expect(verifyCsrfToken("user123", token, signature.slice(0, -1))).toBe(false);
    });

    it("should reject if signature length is same but content is different", () => {
      const { token, signature } = issueCsrfToken("user123", "nonce456");
      const badSignature = signature.substring(0, signature.length - 1) + (signature.endsWith('a') ? 'b' : 'a');
      expect(verifyCsrfToken("user123", token, badSignature)).toBe(false);
    });

    it("should reject for valid signature but wrong userId", () => {
      const { token, signature } = issueCsrfToken("user123", "nonce456");
      expect(verifyCsrfToken("user124", token, signature)).toBe(false);
    });

    it("should reject for valid signature but wrong token", () => {
      const { signature } = issueCsrfToken("user123", "nonce456");
      expect(verifyCsrfToken("user123", "nonce457", signature)).toBe(false);
    });
  });
});
