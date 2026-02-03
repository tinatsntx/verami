import { HttpError, IS_LEGACY_INTAKE, getMemberJSON, patchJSON, postJSON } from "./http";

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

const resolveDraftEmail = (payload: unknown, explicitEmail?: string | null): string | null => {
  if (explicitEmail && explicitEmail.trim()) {
    return explicitEmail.trim().toLowerCase();
  }
  if (!payload || typeof payload !== "object") {
    return null;
  }
  const record = payload as { account?: { email?: string | null } };
  const candidate = record.account?.email;
  if (typeof candidate !== "string") {
    return null;
  }
  const trimmed = candidate.trim();
  return trimmed ? trimmed.toLowerCase() : null;
};

let onboardingIntakeAvailable: boolean | null = null;
let onboardingSubmitAvailable: boolean | null = null;

export async function saveIntakeDraft(payload: unknown, email?: string | null): Promise<void> {
  if (!IS_LEGACY_INTAKE && onboardingIntakeAvailable !== false) {
    try {
      await patchJSON<void>("/onboarding/intake", { payload });
      onboardingIntakeAvailable = true;
      return;
    } catch (error) {
      if (error instanceof HttpError && error.response.status === 404) {
        onboardingIntakeAvailable = false;
      } else {
        throw error;
      }
    }
  }

  const resolvedEmail = resolveDraftEmail(payload, email);
  if (!resolvedEmail) {
    throw new Error("Missing intake email for draft save.");
  }
  await postJSON<void>("/v1/intake/save-draft", { email: resolvedEmail, draft: payload });
}

export async function submitIntakeDraft(payload?: unknown): Promise<SubmitIntakeResponse> {
  if (!IS_LEGACY_INTAKE && onboardingSubmitAvailable !== false) {
    try {
      const response = await postJSON<SubmitIntakeResponse>("/onboarding/submit");
      onboardingSubmitAvailable = true;
      return response;
    } catch (error) {
      if (error instanceof HttpError && error.response.status === 404) {
        onboardingSubmitAvailable = false;
      } else {
        throw error;
      }
    }
  }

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
