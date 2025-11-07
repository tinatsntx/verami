import { API_URL } from "../services/config";

const AUTH_HEADERS = {
  Authorization: "Bearer demo-token"
};

async function handle(response: Response) {
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error?.error ?? `Request failed (${response.status})`);
  }
  const json = await response.json();
  return json.data;
}

export function fetchBiometricNotice() {
  return fetch(`${API_URL}/legal/biometric-verification-notice`).then((res) => res.text());
}

export async function startVerificationSession(regionCode: string, consentVersion: string) {
  const response = await fetch(`${API_URL}/verification/sessions`, {
    method: "POST",
    headers: {
      ...AUTH_HEADERS,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ regionCode, consentVersion })
  });
  return handle(response);
}

export async function completeVerificationSession(sessionId: string, payload: any) {
  const response = await fetch(`${API_URL}/verification/sessions/${sessionId}/complete`, {
    method: "POST",
    headers: {
      ...AUTH_HEADERS,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  });
  return handle(response);
}
