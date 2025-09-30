import { API_URL } from "../services/config";

export async function getSuggestions(snapshot: any, yourName: string) {
  const r = await fetch(`${API_URL}/v1/matches/suggestions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ snapshot, yourName }),
  });
  return r.json();
}

export async function getOpeners(yourName: string, theirName: string, brief: string) {
  const r = await fetch(`${API_URL}/v1/matches/openers`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ yourName, theirName, brief }),
  });
  return r.json();
}

export async function draftIntro(yourName: string, theirName: string, brief: string) {
  const r = await fetch(`${API_URL}/v1/matches/intro/draft`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ yourName, theirName, brief }),
  });
  return r.json();
}
