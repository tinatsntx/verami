import { getJSON, postJSON } from "./http";

type IntakeStartResponse = {
  ok: true;
  sessionId: string;
  reply?: string;
  existingSnapshot?: Record<string, unknown> | null;
  existingSnapshotUpdatedAt?: string | null;
  existingIntakeSummary?: string | null;
};

type IntakeReplyResponse = {
  ok: true;
  reply?: string;
};

type IntakeCompleteResponse = {
  ok: true;
  snapshot?: Record<string, unknown>;
};

export async function startConciergeIntake(name: string, intakeSummary?: string, email?: string) {
  const body: Record<string, unknown> = { name };
  if (typeof intakeSummary === "string") {
    const trimmed = intakeSummary.trim();
    if (trimmed) {
      body.intakeSummary = trimmed;
    }
  }
  if (typeof email === "string") {
    const normalized = email.trim();
    if (normalized) {
      body.email = normalized.toLowerCase();
    }
  }
  const payload = await postJSON<IntakeStartResponse>("/v1/concierge/intake/start", body);
  return {
    sessionId: payload.sessionId,
    reply: payload.reply ?? "",
    existingSnapshot: payload.existingSnapshot ?? null,
    existingSnapshotUpdatedAt: payload.existingSnapshotUpdatedAt ?? null,
    existingIntakeSummary: payload.existingIntakeSummary ?? null,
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

type ConciergePreviousResponse = {
  ok: true;
  snapshot?: Record<string, unknown>;
  intakeSummary?: string | null;
  name?: string | null;
  updatedAt?: string;
};

export async function fetchPreviousConciergeSnapshot(email: string) {
  const normalized = email.trim().toLowerCase();
  const payload = await getJSON<ConciergePreviousResponse>(
    `/v1/concierge/intake/previous?email=${encodeURIComponent(normalized)}`,
  );
  return {
    snapshot: payload.snapshot ?? null,
    intakeSummary: payload.intakeSummary ?? null,
    name: payload.name ?? null,
    updatedAt: payload.updatedAt ?? null,
  };
}
