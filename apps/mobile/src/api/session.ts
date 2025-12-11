import { API_URL } from "../services/config";

export type SessionUser = {
  id: string;
  email?: string | null;
  phone?: string | null;
};

export type SessionResponse = {
  user: SessionUser;
};

export async function fetchSession(): Promise<SessionResponse> {
  const r = await fetch(`${API_URL}/me`, {
    credentials: "include",
  });
  if (!r.ok) {
    throw new Error(`Session failed (${r.status})`);
  }
  return r.json() as Promise<SessionResponse>;
}
