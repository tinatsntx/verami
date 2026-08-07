export type IntakeVerificationGateReason =
  | "phone_verification_required"
  | "selfie_verification_required"
  | "selfie_verification_pending"
  | "selfie_verification_retry_required";

export type IntakeVerificationGateResult =
  | { ready: true; reason: null; message: null }
  | { ready: false; reason: IntakeVerificationGateReason; message: string };

type IntakeVerificationGateInput = {
  phoneVerified: boolean;
  baselineSelfieRequired: boolean;
  selfieStatus: string | null | undefined;
};

function normalizeSelfieStatus(value: string | null | undefined): string {
  return (value ?? "none").trim().toLowerCase();
}

export function evaluateIntakeVerificationGate(
  input: IntakeVerificationGateInput,
): IntakeVerificationGateResult {
  if (!input.phoneVerified) {
    return {
      ready: false,
      reason: "phone_verification_required",
      message: "Please verify your phone before completing intake.",
    };
  }

  if (!input.baselineSelfieRequired) {
    return { ready: true, reason: null, message: null };
  }

  const selfieStatus = normalizeSelfieStatus(input.selfieStatus);
  if (selfieStatus === "approved") {
    return { ready: true, reason: null, message: null };
  }
  if (
    selfieStatus === "pending" ||
    selfieStatus === "uploading" ||
    selfieStatus === "needs_manual_review"
  ) {
    return {
      ready: false,
      reason: "selfie_verification_pending",
      message:
        "Thanks — your selfie is still being reviewed. You can save and return; we’ll update your status when it’s ready.",
    };
  }
  if (selfieStatus === "rejected") {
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
