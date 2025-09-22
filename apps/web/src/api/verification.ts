const API_URL = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:4000";

export type VerificationStatusResponse = {
  status: "pending" | "verified" | "failed";
  redaction?: { docType: boolean; number: boolean };
  updatedAt?: string;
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

async function safeJson(response: Response) {
  try {
    return await response.json();
  } catch (_error) {
    return null;
  }
}
