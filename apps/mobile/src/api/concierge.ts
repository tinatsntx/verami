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

export type ConciergeReplyOptions = {
  text?: string;
  directive?: "skip" | "refine" | "date_idea";
  context?: string;
};

export async function replyIntake(sessionId: string, input: string | ConciergeReplyOptions) {
  const body: Record<string, unknown> = { sessionId };
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (trimmed) {
      body.text = trimmed;
    }
  } else {
    if (input.text && input.text.trim()) {
      body.text = input.text.trim();
    }
    if (input.directive) {
      body.directive = input.directive;
    }
    if (input.context && input.context.trim()) {
      body.context = input.context.trim();
    }
  }
  if (!body.text && !body.directive) {
    throw new Error("Concierge reply requires text or directive");
  }
  const r = await fetch(API_URL + "/v1/concierge/intake/reply", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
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
