const API_URL = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:4000";
const PHONE_DEFAULT_COUNTRY = import.meta.env.VITE_PHONE_DEFAULT_COUNTRY ?? "US";

export type VerificationStatusResponse = {
  status: "pending" | "verified" | "failed";
  redaction?: { docType: boolean; number: boolean };
  updatedAt?: string;
} | null;

export type PhoneVerificationStatus = {
  status: "pending" | "approved" | "canceled" | "denied";
  phone: string;
  carrierType?: string | null;
  carrierName?: string | null;
  verifiedAt?: string | null;
  lastSentAt?: string | null;
  provider?: string;
  mockCode?: string | null;
} | null;

export async function startVerification(email: string, documentType: "drivers_license" | "passport" | "id_card") {
  const response = await fetch(`${API_URL}/v1/verification/document/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, documentType }),
  });

  if (!response.ok) {
    const payload = await safeJson(response);
    throw new Error(payload?.error ?? `verification_start_failed_${response.status}`);
  }

  return response.json() as Promise<{ ok: boolean }>;
}

export async function getVerificationStatus(email: string): Promise<VerificationStatusResponse> {
  const response = await fetch(`${API_URL}/v1/verification/status?email=${encodeURIComponent(email)}`);

  if (!response.ok) {
    const payload = await safeJson(response);
    throw new Error(payload?.error ?? `verification_status_failed_${response.status}`);
  }

  const payload = (await response.json()) as { ok: boolean; status: VerificationStatusResponse };
  return payload.status ?? null;
}

export async function startPhoneVerification(email: string, phone: string, country = PHONE_DEFAULT_COUNTRY) {
  const response = await fetch(`${API_URL}/v1/verification/phone/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, phone, country }),
  });

  const payload = await safeJson(response);
  if (!response.ok) {
    const error = new Error(payload?.error ?? `phone_verification_start_failed_${response.status}`);
    (error as any).code = payload?.error ?? null;
    throw error;
  }

  return (payload?.result ?? null) as PhoneVerificationStatus;
}

export async function checkPhoneVerification(
  email: string,
  phone: string,
  code: string,
  country = PHONE_DEFAULT_COUNTRY,
) {
  const response = await fetch(`${API_URL}/v1/verification/phone/check`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, phone, code, country }),
  });

  const payload = await safeJson(response);
  if (!response.ok) {
    const error = new Error(payload?.error ?? `phone_verification_check_failed_${response.status}`);
    (error as any).code = payload?.error ?? null;
    throw error;
  }

  return (payload?.result ?? null) as PhoneVerificationStatus;
}

export async function getPhoneVerificationStatus(email: string) {
  const response = await fetch(`${API_URL}/v1/verification/phone/status?email=${encodeURIComponent(email)}`);
  const payload = await safeJson(response);

  if (!response.ok) {
    const error = new Error(payload?.error ?? `phone_verification_status_failed_${response.status}`);
    (error as any).code = payload?.error ?? null;
    throw error;
  }

  return (payload?.status ?? null) as PhoneVerificationStatus;
}

async function safeJson(response: Response) {
  try {
    return await response.json();
  } catch (_error) {
    return null;
  }
}
