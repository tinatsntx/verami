export type VerificationLevelSummary = {
  phoneVerified: boolean;
  selfieStatus: string;
  verificationLevel: number;
  nextSteps: string[];
};

type VerificationLevelInput = {
  phoneVerified: boolean;
  selfieStatus?: string | null;
  documentStatus?: string | null;
};

const normalizeSelfieStatus = (value: string | null | undefined): string => {
  if (typeof value !== "string") {
    return "none";
  }
  const trimmed = value.trim();
  return trimmed.length ? trimmed : "none";
};

export function buildVerificationLevel(input: VerificationLevelInput): VerificationLevelSummary {
  const phoneVerified = Boolean(input.phoneVerified);
  const selfieStatus = normalizeSelfieStatus(input.selfieStatus);
  const selfieApproved = selfieStatus === "approved";
  const documentVerified = input.documentStatus === "verified";

  let level = 0;
  if (phoneVerified) {
    level = 1;
  }
  if (phoneVerified && selfieApproved) {
    level = 2;
  }
  if (level >= 2 && documentVerified) {
    level = 3;
  }

  const nextSteps: string[] = [];
  if (!phoneVerified) {
    nextSteps.push("verify_phone");
  } else if (!selfieApproved) {
    nextSteps.push("verify_selfie");
  }

  return {
    phoneVerified,
    selfieStatus,
    verificationLevel: level,
    nextSteps,
  };
}
