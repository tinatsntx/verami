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
});
