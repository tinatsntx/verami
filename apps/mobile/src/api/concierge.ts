import { API_URL } from "../services/config";

export async function fetchPreviousByEmail(email: string) {
  const r = await fetch(`${API_URL}/v1/concierge/intake/previous`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  return r.json();
}

export async function startIntake(name: string, email?: string) {
  const r = await fetch(`${API_URL}/v1/concierge/intake/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, email }),
  });
  return r.json();
}

export async function replyIntake(sessionId: string, text: string) {
  const r = await fetch(`${API_URL}/v1/concierge/intake/reply`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId, text }),
  });
  return r.json();
}

export async function completeIntake(sessionId: string, email?: string) {
  const r = await fetch(`${API_URL}/v1/concierge/intake/complete`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId, email }),
  });
  return r.json();
}
