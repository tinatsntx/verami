import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app";
import { verifyTurnstileToken } from "../services/turnstile";
import { requestOtpForEmail } from "../services/otpService";

vi.mock("../services/turnstile", () => ({
  verifyTurnstileToken: vi.fn(),
}));
vi.mock("../services/otpService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/otpService")>()),
  requestOtpForEmail: vi.fn(),
}));

describe("POST /v1/auth/request-otp with a failed Turnstile check", () => {
  beforeEach(() => {
    vi.stubEnv("ENABLE_CSRF", "false");
  });

  it.each([
    ["missing_token", "turnstile_required"],
    ["verification_failed", "turnstile_failed"],
  ] as const)("answers 400 VALIDATION_ERROR when the check reports %s", async (reason, expectedReason) => {
    vi.mocked(verifyTurnstileToken).mockResolvedValue({
      enabled: true,
      success: false,
      reason,
      errorCodes: [],
    });

    const response = await request(createApp())
      .post("/v1/auth/request-otp")
      .send({ email: "member@example.test" })
      .timeout({ response: 3000 });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      error: {
        code: "VALIDATION_ERROR",
        message: "Complete the security check and try again.",
        details: {
          reason: expectedReason,
          retryable: false,
          fields: { turnstileToken: ["Complete the security check and try again."] },
        },
      },
    });
    expect(requestOtpForEmail).not.toHaveBeenCalled();
  });
});
