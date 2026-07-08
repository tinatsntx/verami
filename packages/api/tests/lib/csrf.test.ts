import { describe, it, expect } from "vitest";
import { issueCsrfToken, verifyCsrfToken } from "../../src/lib/csrf";
import { hmac } from "../../src/lib/hash";
import { env } from "../../src/config/env";
import crypto from "node:crypto";

describe("CSRF Token utilities", () => {
  describe("issueCsrfToken", () => {
    it("should issue a token and deterministic signature", () => {
      const userId = "user-123";
      const nonce = crypto.randomUUID();
      const result = issueCsrfToken(userId, nonce);

      expect(result.token).toBe(nonce);

      const expectedSignature = hmac(env.CSRF_SECRET, `${userId}:${nonce}`);
      expect(result.signature).toBe(expectedSignature);
    });

    it("should issue different signatures for different nonces", () => {
      const userId = "user-123";
      const result1 = issueCsrfToken(userId, "nonce-1");
      const result2 = issueCsrfToken(userId, "nonce-2");

      expect(result1.signature).not.toBe(result2.signature);
    });

    it("should issue different signatures for different users with the same nonce", () => {
      const nonce = "shared-nonce";
      const result1 = issueCsrfToken("user-1", nonce);
      const result2 = issueCsrfToken("user-2", nonce);

      expect(result1.signature).not.toBe(result2.signature);
    });
  });

  describe("verifyCsrfToken", () => {
    it("should return true for a valid user, token, and signature", () => {
      const userId = "user-123";
      const nonce = "valid-nonce-456";
      const tokenObj = issueCsrfToken(userId, nonce);

      expect(verifyCsrfToken(userId, tokenObj.token, tokenObj.signature)).toBe(true);
    });

    it("should return false if any parameter is missing", () => {
      const userId = "user-123";
      const token = "some-token";
      const signature = "some-sig";

      expect(verifyCsrfToken("", token, signature)).toBe(false);
      expect(verifyCsrfToken(userId, "", signature)).toBe(false);
      expect(verifyCsrfToken(userId, undefined, signature)).toBe(false);
      expect(verifyCsrfToken(userId, token, "")).toBe(false);
      expect(verifyCsrfToken(userId, token, undefined)).toBe(false);
    });

    it("should return false if the signature is for a different user", () => {
      const nonce = "my-nonce";
      const tokenObj = issueCsrfToken("user-A", nonce);

      // Verify with user-B instead
      expect(verifyCsrfToken("user-B", tokenObj.token, tokenObj.signature)).toBe(false);
    });

    it("should return false if the signature is for a different token", () => {
      const userId = "user-123";
      const tokenObj = issueCsrfToken(userId, "my-nonce");

      // Verify with a different token
      expect(verifyCsrfToken(userId, "different-nonce", tokenObj.signature)).toBe(false);
    });

    it("should return false for invalid signature format/length", () => {
      const userId = "user-123";
      const tokenObj = issueCsrfToken(userId, "my-nonce");

      // Valid signature is likely 64 hex characters (sha256)
      // Provide a totally different length to trigger length mismatch
      expect(verifyCsrfToken(userId, tokenObj.token, "bad-sig")).toBe(false);
    });
  });
});
