import { API_URL } from "../services/config";
import { authHeaders } from "./authHeaders";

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
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ matchId })
  });
  return handle(response);
}

export async function deleteProxySession(id: string) {
  const response = await fetch(`${API_URL}/proxy/sessions/${id}`, {
    method: "DELETE",
    headers: authHeaders()
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error?.error ?? "Unable to end proxy session");
  }
}
