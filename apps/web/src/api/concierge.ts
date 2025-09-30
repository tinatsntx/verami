import { postJSON } from "./http";

type IntakeStartResponse = {
  ok: true;
  sessionId: string;
  reply?: string;
};

type IntakeReplyResponse = {
  ok: true;
  reply?: string;
};

type IntakeCompleteResponse = {
  ok: true;
  snapshot?: Record<string, unknown>;
};

export async function startConciergeIntake(name: string, intakeSummary?: string) {
  const body: Record<string, unknown> = { name };
  if (typeof intakeSummary === 'string') {
    const trimmed = intakeSummary.trim();
    if (trimmed) {
      body.intakeSummary = trimmed;
    }
  }
  const payload = await postJSON<IntakeStartResponse>("/v1/concierge/intake/start", body);
  return {
    sessionId: payload.sessionId,
    reply: payload.reply ?? "",
  };
}

export async function sendConciergeReply(sessionId: string, text: string) {
  const payload = await postJSON<IntakeReplyResponse>("/v1/concierge/intake/reply", {
    sessionId,
    text,
  });
  return payload.reply ?? "";
}

export async function completeConciergeIntake(sessionId: string) {
  const payload = await postJSON<IntakeCompleteResponse>("/v1/concierge/intake/complete", { sessionId });
  return payload.snapshot ?? {};
}
