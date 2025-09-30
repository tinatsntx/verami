import { getJSON, postJSON } from "./http";

type IntakeStartResponse = {
  ok: true;
  sessionId: string;
  reply?: string;
  savedSnapshot?: Record<string, unknown> | null;
  savedUpdatedAt?: string | null;
  savedIntakeSummary?: string | null;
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
    savedSnapshot: payload.savedSnapshot ?? null,
    savedSnapshotUpdatedAt: payload.savedUpdatedAt ?? null,
    savedIntakeSummary: payload.savedIntakeSummary ?? null,
  };
}

export async function sendConciergeReply(sessionId: string, text: string) {
  const payload = await postJSON<IntakeReplyResponse>("/v1/concierge/intake/reply", {
    sessionId,
    text,
  });
  return payload.reply ?? "";
}

export async function completeConciergeIntake(sessionId: string, email?: string) {
  const body: Record<string, unknown> = { sessionId };
  if (typeof email === "string" && email.trim()) {
    body.email = email.trim().toLowerCase();
  }
  const payload = await postJSON<IntakeCompleteResponse>("/v1/concierge/intake/complete", body);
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
  const payload = await postJSON<ConciergePreviousResponse>("/v1/concierge/intake/previous", {
    email: normalized,
  });
  return {
    snapshot: payload.snapshot ?? null,
    intakeSummary: payload.intakeSummary ?? null,
    name: payload.name ?? null,
    updatedAt: payload.updatedAt ?? null,
  };
}
