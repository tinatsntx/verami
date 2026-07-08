import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { verifyRecentReauth, issueReauthProof } from "../../src/lib/reauth";
import { env } from "../../src/config/env";
import crypto from "node:crypto";

describe("reauth", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("issueReauthProof", () => {
    it("should issue a valid proof", () => {
      const timestamp = 1600000000000;
      const userId = "user-123";

      const proof = issueReauthProof(userId, timestamp);

      expect(proof.timestamp).toBe(timestamp);
      expect(typeof proof.signature).toBe("string");
      expect(proof.signature.length).toBeGreaterThan(0);
    });
  });

  describe("verifyRecentReauth", () => {
    it("should return false if parameters are missing", () => {
      expect(verifyRecentReauth("", "123", "sig")).toBe(false);
      expect(verifyRecentReauth("user", undefined, "sig")).toBe(false);
      expect(verifyRecentReauth("user", "123", undefined)).toBe(false);
    });

    it("should return false if timestamp is invalid", () => {
      expect(verifyRecentReauth("user", "invalid", "sig")).toBe(false);
      expect(verifyRecentReauth("user", "NaN", "sig")).toBe(false);
      expect(verifyRecentReauth("user", "Infinity", "sig")).toBe(false);
    });

    it("should return true for a valid, recent proof", () => {
      const now = 1600000000000;
      vi.setSystemTime(now);

      const userId = "user-123";
      const proof = issueReauthProof(userId, now);

      expect(verifyRecentReauth(userId, String(proof.timestamp), proof.signature)).toBe(true);
    });

    it("should return false if the proof is too old", () => {
      const now = 1600000000000;
      vi.setSystemTime(now);

      const userId = "user-123";
      const proof = issueReauthProof(userId, now - (env.RECENT_REAUTH_MAX_AGE_SECONDS * 1000) - 1);

      expect(verifyRecentReauth(userId, String(proof.timestamp), proof.signature)).toBe(false);
    });

    it("should return false if the signature is invalid (tampered)", () => {
      const now = 1600000000000;
      vi.setSystemTime(now);

      const userId = "user-123";
      const proof = issueReauthProof(userId, now);

      expect(verifyRecentReauth(userId, String(proof.timestamp), proof.signature + "tampered")).toBe(false);
    });

    it("should return false if the signature is valid but for a different user", () => {
      const now = 1600000000000;
      vi.setSystemTime(now);

      const proof = issueReauthProof("user-123", now);

      expect(verifyRecentReauth("user-456", String(proof.timestamp), proof.signature)).toBe(false);
    });

    it("should return false if crypto.timingSafeEqual throws", () => {
      const now = 1600000000000;
      vi.setSystemTime(now);
      const userId = "user-123";
      const proof = issueReauthProof(userId, now);

      vi.spyOn(crypto, 'timingSafeEqual').mockImplementation(() => {
        throw new Error("mock error");
      });

      expect(verifyRecentReauth(userId, String(proof.timestamp), proof.signature)).toBe(false);
    });
  });
});
