const API_URL = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:4000";

export type FeedbackAction = "more_like_this" | "less_like_this" | "hard_no";

type FeedbackPayload = {
  email: string;
  matchId: string;
  action: FeedbackAction;
};

type FeedbackResponse = {
  ok: boolean;
  error?: string;
};

export async function sendFeedback(email: string, matchId: string, action: FeedbackAction): Promise<void> {
  const payload: FeedbackPayload = { email, matchId, action };

  const response = await fetch(`${API_URL}/v1/feedback`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    let message = `feedback_request_failed_${response.status}`;
    try {
      const data = (await response.json()) as FeedbackResponse;
      if (typeof data?.error === "string" && data.error.trim().length > 0) {
        message = data.error;
      }
    } catch (_error) {
      // ignore parse errors
    }
    throw new Error(message);
  }
}
