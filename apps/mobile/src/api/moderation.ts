import { API_URL } from "../services/config";

const AUTH_HEADERS = {
  Authorization: "Bearer demo-token"
};

export type ModerationDecision = {
  action: "allow" | "nudge" | "throttle" | "restrict";
  score: number;
  riskScore: number;
  riskStatus: "ok" | "warn" | "restricted";
  nudges: string[];
  flags: string[];
};

export async function moderateText(text: string, acknowledged = false): Promise<ModerationDecision> {
  const response = await fetch(`${API_URL}/moderation/events`, {
    method: "POST",
    headers: {
      ...AUTH_HEADERS,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      type: "text",
      text,
      acknowledged
    })
  });

  if (!response.ok) {
    throw new Error(`Moderation request failed (${response.status})`);
  }
  const json = await response.json();
  return json.data as ModerationDecision;
}

export async function fetchRiskSummary(userId: string): Promise<{ score: number; status: string }> {
  const response = await fetch(`${API_URL}/risk/${userId}`, {
    headers: AUTH_HEADERS
  });
  if (!response.ok) {
    throw new Error(`Unable to load risk summary (${response.status})`);
  }
  const json = await response.json();
  return json.data as { score: number; status: string };
}

export async function blockProfile(targetUserId: string, reason?: string) {
  const response = await fetch(`${API_URL}/moderation/block`, {
    method: "POST",
    headers: {
      ...AUTH_HEADERS,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ targetUserId, reason })
  });
  if (!response.ok) {
    throw new Error(`Unable to block profile (${response.status})`);
  }
  return response.json();
}

export async function unblockProfile(targetUserId: string) {
  const response = await fetch(`${API_URL}/moderation/block/${targetUserId}`, {
    method: "DELETE",
    headers: AUTH_HEADERS
  });
  if (!response.ok) {
    throw new Error(`Unable to unblock profile (${response.status})`);
  }
  return response.json();
}

export async function submitReport(subjectUserId: string, reason: string, notes?: string) {
  const response = await fetch(`${API_URL}/reports`, {
    method: "POST",
    headers: {
      ...AUTH_HEADERS,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ subjectUserId, reason, notes })
  });
  if (!response.ok) {
    throw new Error(`Unable to file report (${response.status})`);
  }
  return response.json();
}
