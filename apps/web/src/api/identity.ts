import { getJSON, postFormData, postJSON } from "./http";

export type IdentityStatusResponse = {
  phoneVerified: boolean;
  phoneVerifiedAt?: string | null;
  selfieStatus: "none" | "uploading" | "pending" | "needs_manual_review" | "approved" | "rejected";
  selfieReviewReason?: string | null;
};

export async function startPhoneVerification(params: { userId: string; phoneNumber: string }) {
  return postJSON<{ ok: boolean; error?: string }>("/api/identity/phone/start", params);
}

export async function checkPhoneVerification(params: { userId: string; phoneNumber: string; code: string }) {
  return postJSON<{ ok: boolean; phoneVerified: boolean }>("/api/identity/phone/check", params);
}

export async function fetchIdentityStatus(userId: string): Promise<IdentityStatusResponse> {
  const encoded = encodeURIComponent(userId);
  return getJSON<IdentityStatusResponse>(`/api/identity/status?userId=${encoded}`);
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
  return getJSON<{ ok: boolean }>(`/api/identity/selfie/session/${encodeURIComponent(token)}`);
}

export async function uploadSelfie(payload: { token: string; file: File }): Promise<{ ok: boolean; status: string }> {
  const formData = new FormData();
  formData.append("token", payload.token);
  formData.append("file", payload.file);
  return postFormData<{ ok: boolean; status: string }>("/api/identity/selfie/upload", formData);
}
