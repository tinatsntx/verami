import { API_URL } from "../services/config";

const AUTH_HEADERS = {
  Authorization: "Bearer demo-token"
};

export type CallSessionResponse = {
  callId: string;
  peerUserId: string;
  signalingToken: string;
  signalingUrl: string;
  iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }>;
  expiresAt: string;
};

async function handleResponse(response: Response) {
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error?.error ?? `Request failed (${response.status})`);
  }
  const json = await response.json();
  return json.data;
}

export async function createCallSession(matchId: string, offer?: Record<string, unknown>): Promise<CallSessionResponse> {
  const response = await fetch(`${API_URL}/voice/calls`, {
    method: "POST",
    headers: {
      ...AUTH_HEADERS,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ matchId, offer })
  });
  return handleResponse(response);
}

export async function sendCallSignal(callId: string, type: string, payload: unknown) {
  const response = await fetch(`${API_URL}/voice/calls/${callId}/signals`, {
    method: "POST",
    headers: {
      ...AUTH_HEADERS,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ type, payload })
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error?.error ?? `Signal failed (${response.status})`);
  }
}

export async function endCall(callId: string, reason?: string) {
  const response = await fetch(`${API_URL}/voice/calls/${callId}/end`, {
    method: "POST",
    headers: {
      ...AUTH_HEADERS,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ reason })
  });
  return handleResponse(response);
}

export async function submitCallFeedback(callId: string, rating: number, notes?: string) {
  const response = await fetch(`${API_URL}/voice/calls/${callId}/feedback`, {
    method: "POST",
    headers: {
      ...AUTH_HEADERS,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ rating, notes })
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error?.error ?? "Unable to submit feedback");
  }
}

export async function reportCall(reason: string, notes?: string, callId?: string, subjectUserId?: string) {
  const response = await fetch(`${API_URL}/reports`, {
    method: "POST",
    headers: {
      ...AUTH_HEADERS,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ reason, notes, callId, subjectUserId })
  });
  return handleResponse(response);
}
