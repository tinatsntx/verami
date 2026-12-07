import { HttpError, getMemberJSON, postJSON } from "./http";

export type UserState =
  | "UNVERIFIED"
  | "VERIFIED_ONBOARDING"
  | "PENDING_REVIEW"
  | "ACTIVE"
  | "NEEDS_CHANGES"
  | "SUSPENDED";

export type UserRole = "USER" | "ADMIN";

export type NextStep = "COMPLETE_INTAKE" | "AWAIT_REVIEW" | "READY_TO_USE" | "FIX_CHANGES";

export type FeatureFlags = {
  canAccessIntake: boolean;
  canUseMessaging: boolean;
  canSeeDiscovery: boolean;
  profileStatus: UserState;
};

export type SessionUser = {
  id: string;
  email: string | null;
  emailVerifiedAt: string | null;
  intakeComplete?: boolean;
  phone: string | null;
  phoneVerifiedAt: string | null;
  state: UserState;
  role: UserRole;
  createdAt: string;
  updatedAt: string;
};

export type SessionProfile = {
  userId: string;
  displayName: string | null;
  birthdate: string | null;
  gender: string | null;
  bio: string | null;
  photos: string[];
  location: string | null;
  visible: boolean;
  reviewNotes: string | null;
  lastSubmittedAt: string | null;
  createdAt: string;
  updatedAt: string;
} | null;

export type IntakeStatus = "DRAFT" | "SUBMITTED";

export type SessionIntake = {
  id: string;
  status: IntakeStatus;
  updatedAt: string;
  currentStep: string | null;
  /** Legacy clients may still supply this; `/me` no longer returns draft answers. */
  payload?: unknown;
} | null;

export type SessionResponse = {
  user: SessionUser;
  profile: SessionProfile;
  intake: SessionIntake;
  features: FeatureFlags;
  nextStep: NextStep;
};

export type SubmitIntakeResponse = {
  intake: {
    id: string;
    status: IntakeStatus;
  };
  user: SessionUser;
  nextStep: NextStep;
};

export async function fetchSession(): Promise<SessionResponse | null> {
  try {
    return await getMemberJSON<SessionResponse>("/me", { cache: "no-store" });
  } catch (error) {
    if (error instanceof HttpError && error.response.status === 401) {
      return null;
    }
    throw error;
  }
}

export type StartEmailVerificationResponse = {
  ok?: boolean;
  /** The backend skips sending when the email is already verified. */
  alreadyVerified?: boolean;
};

export async function startEmailVerification(
  email: string,
  turnstileToken?: string | null,
): Promise<StartEmailVerificationResponse> {
  const init = turnstileToken
    ? {
        headers: {
          "x-turnstile-token": turnstileToken,
        },
      }
    : undefined;
  const body = await postJSON<StartEmailVerificationResponse | null | undefined>(
    "/api/auth/request-email",
    { email },
    init,
  );
  return body && typeof body === "object" ? body : {};
}

export type StartSmsResponse = {
  ok: boolean;
  mockCode?: string | null;
};

export async function verifyEmail(token: string): Promise<void> {
  await postJSON<void>("/auth/verify-email", { token });
}

export async function refreshSession(): Promise<void> {
  await postJSON<void>("/auth/refresh");
}

export async function logout(): Promise<void> {
  await postJSON<void>("/auth/logout");
}

export async function saveIntakeDraft(payload: unknown, currentStep?: string): Promise<void> {
  await postJSON<void>("/v1/intake/save-draft", {
    draft: payload,
    currentStep,
  });
}

export async function submitIntakeDraft(payload?: unknown): Promise<SubmitIntakeResponse> {
  if (!payload) {
    throw new Error("Missing intake payload for legacy submit.");
  }
  return postJSON<SubmitIntakeResponse>("/v1/intake/submit", payload);
}

export async function startSmsVerification(phone: string): Promise<StartSmsResponse> {
  return postJSON<StartSmsResponse>("/auth/start-sms", { phone });
}

export async function verifySmsCode(phone: string, code: string): Promise<void> {
  await postJSON<void>("/auth/verify-sms", { phone, code });
}
