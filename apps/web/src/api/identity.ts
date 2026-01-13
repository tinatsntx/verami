import { HttpError, getJSON, postFormData, postJSON } from "./http";

export type IdentityStatusResponse = {
  phoneVerified: boolean;
  phoneVerifiedAt?: string | null;
  selfieStatus: "none" | "uploading" | "pending" | "needs_manual_review" | "approved" | "rejected";
  selfieReviewReason?: string | null;
};

export type LegacyPhoneVerificationStatus = {
  status: "pending" | "approved" | "canceled" | "denied";
  phone?: string;
  carrierType?: string | null;
  carrierName?: string | null;
  verifiedAt?: string | null;
  lastSentAt?: string | null;
  provider?: string | null;
};

type LegacyPhoneStatusEnvelope = {
  ok: boolean;
  status: LegacyPhoneVerificationStatus | null;
  provider?: string | null;
};

type StartPhoneParams = {
  phoneNumber: string;
  email: string;
  country?: string;
  preferLegacy?: boolean;
};

type CheckPhoneParams = {
  phoneNumber: string;
  code: string;
  email: string;
  country?: string;
  preferLegacy?: boolean;
};

export async function startPhoneVerification(params: StartPhoneParams) {
  if (params.preferLegacy) {
    return postJSON<{ ok: boolean; error?: string }>("/v1/verification/phone/start", {
      email: params.email,
      phone: params.phoneNumber,
      country: params.country,
    });
  }
  try {
    return await postJSON<{ ok: boolean; error?: string }>("/api/identity/phone/start", {
      phoneNumber: params.phoneNumber,
    });
  } catch (error) {
    if (error instanceof HttpError && error.response.status === 401) {
      return postJSON<{ ok: boolean; error?: string }>("/v1/verification/phone/start", {
        email: params.email,
        phone: params.phoneNumber,
        country: params.country,
      });
    }
    throw error;
  }
}

export async function checkPhoneVerification(params: CheckPhoneParams) {
  if (params.preferLegacy) {
    return postJSON<{ ok: boolean; result?: { status?: string } }>(
      "/v1/verification/phone/check",
      {
        email: params.email,
        phone: params.phoneNumber,
        code: params.code,
        country: params.country,
      },
    );
  }
  try {
    return await postJSON<{ ok: boolean; phoneVerified: boolean }>("/api/identity/phone/check", {
      phoneNumber: params.phoneNumber,
      code: params.code,
    });
  } catch (error) {
    if (error instanceof HttpError && error.response.status === 401) {
      return postJSON<{ ok: boolean; result?: { status?: string } }>(
        "/v1/verification/phone/check",
        {
          email: params.email,
          phone: params.phoneNumber,
          code: params.code,
          country: params.country,
        },
      );
    }
    throw error;
  }
}

export async function fetchIdentityStatus(userId: string): Promise<IdentityStatusResponse> {
  const encoded = encodeURIComponent(userId);
  return getJSON<IdentityStatusResponse>(`/api/identity/status?userId=${encoded}`, { cache: "no-store" });
}

export async function fetchPhoneVerificationStatus(email: string): Promise<LegacyPhoneVerificationStatus | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  const response = await getJSON<LegacyPhoneStatusEnvelope>(
    `/v1/verification/phone/status?email=${encodeURIComponent(normalized)}`,
  );
  if (!response.ok) {
    return null;
  }
  return response.status ?? null;
}

export type SelfieSessionResponse = {
  ok: boolean;
  token: string;
  captureUrl: string;
};

export async function createSelfieSession(userId: string): Promise<SelfieSessionResponse> {
  return postJSON<SelfieSessionResponse>("/api/identity/selfie/session", { userId });
}

export async function getSelfieSessionStatus(token: string): Promise<{ ok: boolean }> {
  return getJSON<{ ok: boolean }>(`/api/identity/selfie/session/${encodeURIComponent(token)}`, { cache: "no-store" });
}

export async function uploadSelfie(payload: { token: string; file: File }): Promise<{ ok: boolean; status: string }> {
  const formData = new FormData();
  formData.append("token", payload.token);
  formData.append("file", payload.file);
  return postFormData<{ ok: boolean; status: string }>("/api/identity/selfie/upload", formData);
}
