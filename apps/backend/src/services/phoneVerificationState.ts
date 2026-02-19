type PhoneVerificationRow = {
  status?: string | null;
  verifiedAt?: Date | null;
} | null;

type PhoneVerificationState = {
  phoneVerified?: boolean | null;
  phoneVerifiedAt?: Date | null;
  phoneVerification?: PhoneVerificationRow;
};

function normalizeStatus(status: string | null | undefined): string {
  return (status ?? "").trim().toLowerCase();
}

function isApprovedStatus(status: string | null | undefined): boolean {
  const normalized = normalizeStatus(status);
  return normalized === "approved" || normalized === "verified";
}

export function resolvePhoneVerifiedAt(state: PhoneVerificationState): Date | null {
  return state.phoneVerifiedAt ?? state.phoneVerification?.verifiedAt ?? null;
}

export function isPhoneVerified(state: PhoneVerificationState): boolean {
  return Boolean(
    state.phoneVerified ||
      state.phoneVerifiedAt ||
      isApprovedStatus(state.phoneVerification?.status) ||
      state.phoneVerification?.verifiedAt,
  );
}
