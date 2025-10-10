import { getJSON, postJSON, HttpError } from "./http";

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
  try {
    return await postJSON<{ ok: boolean }>("/v1/verification/document/start", { email, documentType });
  } catch (error) {
    return await throwFormattedError(error, "verification_start_failed");
  }
}

export async function getVerificationStatus(email: string): Promise<VerificationStatusResponse> {
  try {
    const payload = await getJSON<{ ok: boolean; status: VerificationStatusResponse }>(
      `/v1/verification/status?email=${encodeURIComponent(email)}`,
    );
    return payload.status ?? null;
  } catch (error) {
    return await throwFormattedError(error, "verification_status_failed");
  }
}

export async function startPhoneVerification(email: string, phone: string, country = PHONE_DEFAULT_COUNTRY) {
  try {
    const payload = await postJSON<{ ok: boolean; result: PhoneVerificationStatus }>(
      "/v1/verification/phone/start",
      { email, phone, country },
    );
    return payload.result ?? null;
  } catch (error) {
    return await throwFormattedError(error, "phone_verification_start_failed");
  }
}

export async function checkPhoneVerification(
  email: string,
  phone: string,
  code: string,
  country = PHONE_DEFAULT_COUNTRY,
) {
  try {
    const payload = await postJSON<{ ok: boolean; result: PhoneVerificationStatus }>(
      "/v1/verification/phone/check",
      { email, phone, code, country },
    );
    return payload.result ?? null;
  } catch (error) {
    return await throwFormattedError(error, "phone_verification_check_failed");
  }
}

export async function getPhoneVerificationStatus(email: string) {
  try {
    const payload = await getJSON<{ ok: boolean; status: PhoneVerificationStatus }>(
      `/v1/verification/phone/status?email=${encodeURIComponent(email)}`,
    );
    return payload.status ?? null;
  } catch (error) {
    return await throwFormattedError(error, "phone_verification_status_failed");
  }
}

async function safeJson(response: Response) {
  try {
    return await response.json();
  } catch (_error) {
    return null;
  }
}

async function throwFormattedError(error: unknown, fallbackPrefix: string): Promise<never> {
  if (error instanceof HttpError) {
    const payload = await safeJson(error.response);
    const fallback = `${fallbackPrefix}_${error.response.status}`;
    const err = new Error(payload?.error ?? fallback);
    (err as any).code = payload?.error ?? null;
    throw err;
  }
  throw error;
}
