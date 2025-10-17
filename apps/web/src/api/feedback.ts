import { HttpError, postJSON } from './http';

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

  try {
    const response = await postJSON<FeedbackResponse>('/v1/feedback', payload);
    if (!response.ok) {
      throw new Error(response.error ?? 'feedback_request_failed');
    }
  } catch (error) {
    if (error instanceof HttpError) {
      let message = `feedback_request_failed_${error.response.status}`;
      try {
        const data = (await error.response.clone().json()) as FeedbackResponse;
        if (typeof data?.error === 'string' && data.error.trim().length > 0) {
          message = data.error;
        }
      } catch {
        // ignore JSON parse errors and fall back to status-based message
      }
      throw new Error(message);
    }
    throw error;
  }
}
