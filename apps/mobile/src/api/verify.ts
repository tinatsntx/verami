import { API_URL } from "../services/config";

export async function startVerification(email: string) {
  const r = await fetch(`${API_URL}/v1/verify/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  return r.json();
}

export async function completeMock(token: string) {
  const r = await fetch(`${API_URL}/v1/verify/mock/complete`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  return r.json();
}

export async function getVerifyStatus(email: string) {
  const u = new URL(`${API_URL}/v1/verify/status`);
  u.searchParams.set("email", email);
  const r = await fetch(u.toString());
  return r.json();
}