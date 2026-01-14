import { HttpError, getMemberJSON, patchJSON, postJSON } from "./http";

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
    return await getMemberJSON<SessionResponse>("/me");
  } catch (error) {
    if (error instanceof HttpError && error.response.status === 401) {
      return null;
    }
    throw error;
  }
}

export async function startEmailVerification(email: string): Promise<void> {
  try {
    await postJSON<void>("/auth/start-email", { email });
    return;
  } catch (error) {
    if (error instanceof HttpError && error.response.status === 404) {
      await postJSON<void>("/api/auth/request-email", { email });
      return;
    }
    throw error;
  }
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

export async function saveIntakeDraft(payload: unknown): Promise<void> {
  await patchJSON<void>("/onboarding/intake", { payload });
}

export async function submitIntakeDraft(): Promise<SubmitIntakeResponse> {
  return postJSON<SubmitIntakeResponse>("/onboarding/submit");
}

export async function startSmsVerification(phone: string): Promise<StartSmsResponse> {
  return postJSON<StartSmsResponse>("/auth/start-sms", { phone });
}

export async function verifySmsCode(phone: string, code: string): Promise<void> {
  await postJSON<void>("/auth/verify-sms", { phone, code });
}
