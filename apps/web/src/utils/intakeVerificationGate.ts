import type { IdentityStatusResponse } from "../api/identity";

export type IntakeVerificationGateReason =
  | "status_loading"
  | "phone_verification_required"
  | "selfie_verification_required"
  | "selfie_verification_pending"
  | "selfie_verification_retry_required";

export type IntakeVerificationGateResult =
  | { ready: true; reason: null; message: null }
  | { ready: false; reason: IntakeVerificationGateReason; message: string };

export function evaluateIntakeVerificationGate(
  status: IdentityStatusResponse | null,
): IntakeVerificationGateResult {
  if (!status) {
    return {
      ready: false,
      reason: "status_loading",
      message: "Checking your verification status…",
    };
  }
  if (!status.phoneVerified) {
    return {
      ready: false,
      reason: "phone_verification_required",
      message: "Please verify your phone before continuing.",
    };
  }

  // Older backends did not return the policy, so fail closed until the rollout is complete.
  const baselineSelfieRequired = status.selfieReview?.requiredForIntake ?? true;
  if (!baselineSelfieRequired) {
    return { ready: true, reason: null, message: null };
  }
  if (status.selfieStatus === "approved") {
    return { ready: true, reason: null, message: null };
  }
  if (
    status.selfieStatus === "pending" ||
    status.selfieStatus === "uploading" ||
    status.selfieStatus === "needs_manual_review"
  ) {
    return {
      ready: false,
      reason: "selfie_verification_pending",
      message:
        "Thanks — your selfie is still being reviewed. You can save and return; we’ll update this page when it’s ready.",
    };
  }
  if (status.selfieStatus === "rejected") {
    return {
      ready: false,
      reason: "selfie_verification_retry_required",
      message:
        "We couldn’t approve that photo. Nothing is wrong with your account — please take a fresh selfie in good lighting.",
    };
  }
  return {
    ready: false,
    reason: "selfie_verification_required",
    message: "Please take the quick selfie before continuing.",
  };
}
