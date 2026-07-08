import { describe, expect, test } from "vitest";
import { issueCsrfToken, verifyCsrfToken } from "../src/lib/csrf";
import { issueReauthProof, verifyRecentReauth } from "../src/lib/reauth";

describe("security guards", () => {
  test("csrf tokens roundtrip", () => {
    const issued = issueCsrfToken("user_1", "nonce123");
    expect(verifyCsrfToken("user_1", issued.token, issued.signature)).toBe(true);
    expect(verifyCsrfToken("user_1", issued.token, "bad")).toBe(false);
  });

  test("reauth proof respects expiry", () => {
    const now = Date.now();
    const issued = issueReauthProof("user_2", now);
    expect(verifyRecentReauth("user_2", String(issued.timestamp), issued.signature)).toBe(true);
    const tooOld = issueReauthProof("user_2", now - 10 * 60 * 1000);
    expect(verifyRecentReauth("user_2", String(tooOld.timestamp), tooOld.signature)).toBe(false);
  });

  test("issueReauthProof generates expected structure and deterministic signatures", () => {
    const timestamp = 1620000000000;
    const proof1 = issueReauthProof("user_123", timestamp);

    // Check structure and types
    expect(proof1).toHaveProperty("timestamp", timestamp);
    expect(typeof proof1.signature).toBe("string");
    expect(proof1.signature).toHaveLength(64); // sha256 hex string

    // Check determinism
    const proof2 = issueReauthProof("user_123", timestamp);
    expect(proof1.signature).toBe(proof2.signature);

    // Check uniqueness with different user
    const proof3 = issueReauthProof("user_456", timestamp);
    expect(proof1.signature).not.toBe(proof3.signature);

    // Check uniqueness with different timestamp
    const proof4 = issueReauthProof("user_123", timestamp + 1000);
    expect(proof1.signature).not.toBe(proof4.signature);
  });
});
