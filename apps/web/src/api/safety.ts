import { postJSON } from "./http";

type SafetyFeedbackResponse = {
  ok: boolean;
};

export async function submitSafetySignalFeedback(signalId: string, notes?: string) {
  const payload = await postJSON<SafetyFeedbackResponse>(`/v1/safety/signals/${signalId}/feedback`, {
    action: "dispute",
    notes
  });
  if (!payload.ok) {
    throw new Error("Unable to submit feedback.");
  }
  return payload;
}
