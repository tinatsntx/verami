import { describe, expect, it } from "vitest";

import type { IdentityStatusResponse } from "../api/identity";
import { evaluateIntakeVerificationGate } from "./intakeVerificationGate";

function status(
  selfieStatus: IdentityStatusResponse["selfieStatus"],
  overrides: Partial<IdentityStatusResponse> = {},
): IdentityStatusResponse {
  return {
    phoneVerified: true,
    selfieStatus,
    selfieReview: {
      enabled: true,
      mode: "manual_review_only",
      requiredForIntake: true,
      memberClaim: "Photo review may include a human check before trust features unlock.",
    },
    faceCheck: {
      enabled: false,
      mode: "off",
      status: "not_started",
      lastReason: null,
      passedAt: null,
      duplicateRiskScore: null,
      latestAttemptId: null,
      nextAction: "complete",
    },
    ...overrides,
  };
}

describe("intake verification gate", () => {
  it.each([
    ["none", false, "selfie_verification_required"],
    ["pending", false, "selfie_verification_pending"],
    ["needs_manual_review", false, "selfie_verification_pending"],
    ["rejected", false, "selfie_verification_retry_required"],
    ["approved", true, null],
  ] as const)("maps baseline selfie state %s", (selfieStatus, ready, reason) => {
    expect(evaluateIntakeVerificationGate(status(selfieStatus))).toMatchObject({ ready, reason });
  });

  it("uses calm recovery copy for pending and rejected reviews", () => {
    expect(evaluateIntakeVerificationGate(status("pending")).message).toMatch(/save and return/i);
    expect(evaluateIntakeVerificationGate(status("rejected")).message).toMatch(
      /nothing is wrong with your account/i,
    );
  });

  it("requires phone before the baseline selfie", () => {
    expect(
      evaluateIntakeVerificationGate(status("approved", { phoneVerified: false })),
    ).toMatchObject({ ready: false, reason: "phone_verification_required" });
  });

  it.each(["disabled", "internal_eval_only"] as const)(
    "does not require a baseline selfie in %s mode",
    (mode) => {
      expect(
        evaluateIntakeVerificationGate(
          status("none", {
            selfieReview: {
              enabled: mode !== "disabled",
              mode,
              requiredForIntake: false,
              memberClaim: "Photo review is not an intake requirement.",
            },
          }),
        ),
      ).toMatchObject({ ready: true, reason: null });
    },
  );

  it.each(["optional", "required_for_matching", "required_for_messaging"] as const)(
    "does not apply Face Check mode %s at intake",
    (mode) => {
      expect(
        evaluateIntakeVerificationGate(
          status("approved", {
            faceCheck: {
              enabled: true,
              mode,
              status: "not_started",
              lastReason: null,
              passedAt: null,
              duplicateRiskScore: null,
              latestAttemptId: null,
              nextAction: "start",
            },
          }),
        ),
      ).toMatchObject({ ready: true, reason: null });
    },
  );
});
