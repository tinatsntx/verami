import { postJSON } from "./http";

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

export type ConciergeCalibrationPayload = {
  summary?: string | null;
  highlights?: string[] | null;
};

export async function startConciergeIntake(
  name: string,
  intakeSummary?: string,
  email?: string,
  calibration?: ConciergeCalibrationPayload
) {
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
  const calibrationSummary = calibration?.summary?.trim();
  if (calibrationSummary) {
    body.calibrationSummary = calibrationSummary.slice(0, 1200);
  }
  if (Array.isArray(calibration?.highlights) && calibration.highlights.length) {
    const highlights = calibration.highlights
      .map((line) => (typeof line === "string" ? line.trim() : ""))
      .filter((line) => line.length)
      .slice(0, 12);
    if (highlights.length) {
      body.calibrationHighlights = highlights.map((line) =>
        line.length > 200 ? `${line.slice(0, 199).trimEnd()}...` : line
      );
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

type ConciergeDirective = "skip" | "refine" | "date_idea";

export type ConciergeReplyOptions = {
  text?: string;
  directive?: ConciergeDirective;
  context?: string;
};

export async function sendConciergeReply(sessionId: string, input: string | ConciergeReplyOptions) {
  const body: Record<string, unknown> = { sessionId };
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (trimmed) {
      body.text = trimmed;
    }
  } else {
    const { text, directive, context } = input;
    if (typeof text === "string" && text.trim()) {
      body.text = text.trim();
    }
    if (directive) {
      body.directive = directive;
    }
    if (typeof context === "string" && context.trim()) {
      body.context = context.trim();
    }
  }

  if (!body.text && !body.directive) {
    throw new Error("Concierge reply requires text or directive");
  }

  const payload = await postJSON<IntakeReplyResponse>("/v1/concierge/intake/reply", body);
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


export async function updateConciergeSnapshotIdentity(
  email: string,
  identity: {
    pronouns: string | null;
    genderIdentities: string[];
    sexualOrientations: string[];
    relationshipStyles: string[];
  },
) {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) {
    throw new Error("Email is required to update the snapshot");
  }
  const payload = {
    email: normalizedEmail,
    identity: {
      pronouns: identity.pronouns,
      genderIdentities: identity.genderIdentities,
      sexualOrientations: identity.sexualOrientations,
      relationshipStyles: identity.relationshipStyles,
    },
  };
  const response = await postJSON<{ ok: boolean; snapshot?: Record<string, unknown>; error?: string }>(
    "/v1/concierge/snapshot/update",
    payload,
  );
  if (!response.ok || !response.snapshot) {
    throw new Error(response.error ?? "Unable to update concierge snapshot");
  }
  return response.snapshot;
}
