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

export async function createProxySession(matchId: string) {
  const response = await fetch(`${API_URL}/proxy/sessions`, {
    method: "POST",
    headers: {
      ...AUTH_HEADERS,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ matchId })
  });
  return handle(response);
}

export async function deleteProxySession(id: string) {
  const response = await fetch(`${API_URL}/proxy/sessions/${id}`, {
    method: "DELETE",
    headers: AUTH_HEADERS
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error?.error ?? "Unable to end proxy session");
  }
}
