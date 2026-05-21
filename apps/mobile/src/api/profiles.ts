import { API_URL } from "../services/config";
import { authHeaders } from "./authHeaders";

export type ProfileView = {
  id: string;
  displayName: string | null;
  incognito: boolean;
  visibility: string;
  likedByViewer: boolean;
  likedViewer: boolean;
};

export async function getIncognitoStatus(): Promise<boolean> {
  const response = await fetch(`${API_URL}/profiles/me`, {
    headers: authHeaders()
  });
  if (!response.ok) {
    throw new Error(`Failed to load incognito status (${response.status})`);
  }
  const json = await response.json();
  return Boolean(json.data?.incognito);
}

export async function setIncognito(enabled: boolean): Promise<boolean> {
  const response = await fetch(`${API_URL}/profiles/me/incognito`, {
    method: "PATCH",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ enabled })
  });
  if (!response.ok) {
    throw new Error(`Unable to update incognito (${response.status})`);
  }
  const json = await response.json();
  return Boolean(json.data?.incognito);
}

export async function fetchFeed(limit = 10): Promise<ProfileView[]> {
  const response = await fetch(`${API_URL}/profiles/feed?limit=${limit}`, {
    headers: authHeaders()
  });
  if (!response.ok) {
    throw new Error(`Failed to load feed (${response.status})`);
  }
  const json = await response.json();
  return Array.isArray(json.data) ? (json.data as ProfileView[]) : [];
}
