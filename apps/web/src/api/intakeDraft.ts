import { getJSON, getLegacyJSON, postJSON, postLegacyJSON, HttpError } from "./http";
import { readLocalIntakeDraft, writeLocalIntakeDraft } from "./intakeStorage";
import type { IntakeDraft, IntakeSubmitInput } from "../schemas/intake";

type IntakeDraftResponse = {
  ok?: boolean;
  draft?: IntakeDraft | null;
  updatedAt?: string | null;
};

const normalizeEmail = (email?: string | null): string | null => {
  if (typeof email !== "string") return null;
  const trimmed = email.trim().toLowerCase();
  return trimmed.length ? trimmed : null;
};

type DraftCandidate = {
  draft: IntakeDraft;
  updatedAt?: string | null;
  source: "local" | "primary" | "legacy";
};

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function parseIsoTimestamp(value: string | null | undefined): number | null {
  if (!isNonEmptyString(value)) {
    return null;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function hasMeaningfulValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.some((item) => hasMeaningfulValue(item));
  if (typeof value === "object") return Object.values(value as Record<string, unknown>).some((entry) => hasMeaningfulValue(entry));
  return false;
}

function hasMeaningfulDraftData(draft: IntakeDraft): boolean {
  const { account: _account, ...rest } = draft;
  return hasMeaningfulValue(rest);
}

function accountSignalScore(draft: IntakeDraft): number {
  const email = typeof draft.account?.email === "string" ? draft.account.email.trim() : "";
  const phone = typeof draft.account?.phone === "string" ? draft.account.phone.trim() : "";
  const otpConsent = Boolean(draft.account?.otpConsent);
  let score = 0;
  if (email.length) score += 1;
  if (phone.length) score += 1;
  if (otpConsent) score += 1;
  return score;
}

function pickPreferredDraft(
  local: DraftCandidate | null,
  remote: DraftCandidate | null,
): DraftCandidate | null {
  if (!local && !remote) return null;
  if (!local) return remote;
  if (!remote) return local;

  const localHasData = hasMeaningfulDraftData(local.draft);
  const remoteHasData = hasMeaningfulDraftData(remote.draft);
  if (localHasData !== remoteHasData) {
    return localHasData ? local : remote;
  }

  if (!localHasData && !remoteHasData) {
    const localAccountScore = accountSignalScore(local.draft);
    const remoteAccountScore = accountSignalScore(remote.draft);
    if (localAccountScore !== remoteAccountScore) {
      return localAccountScore > remoteAccountScore ? local : remote;
    }
  }

  const localTs = parseIsoTimestamp(local.updatedAt);
  const remoteTs = parseIsoTimestamp(remote.updatedAt);

  if (localTs !== null && remoteTs !== null) {
    return localTs >= remoteTs ? local : remote;
  }

  return remote;
}

export async function fetchIntakeDraft(params: {
  userId?: string | null;
  email?: string | null;
}): Promise<IntakeDraft | null> {
  const normalizedEmail = normalizeEmail(params.email);
  const local = readLocalIntakeDraft(params.userId, normalizedEmail ?? params.email ?? null);
  const localCandidate: DraftCandidate | null = local?.draft
    ? {
        draft: local.draft,
        updatedAt: local.updatedAt,
        source: "local",
      }
    : null;

  if (!normalizedEmail) {
    return localCandidate?.draft ?? null;
  }

  try {
    const query = encodeURIComponent(normalizedEmail);
    let primaryCandidate: DraftCandidate | null = null;
    const data = await getJSON<IntakeDraftResponse>(`/v1/intake/draft?email=${query}`);
    if (data?.draft) {
      primaryCandidate = {
        draft: data.draft,
        updatedAt: data.updatedAt ?? null,
        source: "primary",
      };
    }

    let legacyCandidate: DraftCandidate | null = null;
    const legacyData = await getLegacyJSON<IntakeDraftResponse>(`/v1/intake/draft?email=${query}`);
    if (legacyData?.draft) {
      legacyCandidate = {
        draft: legacyData.draft,
        updatedAt: legacyData.updatedAt ?? null,
        source: "legacy",
      };
    }

    const remoteCandidate = pickPreferredDraft(primaryCandidate, legacyCandidate);
    const selected = pickPreferredDraft(localCandidate, remoteCandidate);
    if (selected) {
      if (selected.source !== "local") {
        writeLocalIntakeDraft(selected.draft, params.userId, normalizedEmail);
      }
      return selected.draft;
    }

    return null;
  } catch (error) {
    if (error instanceof HttpError && (error.response.status === 404 || error.response.status === 401)) {
      try {
        const query = encodeURIComponent(normalizedEmail);
        const legacyData = await getLegacyJSON<IntakeDraftResponse>(`/v1/intake/draft?email=${query}`);
        if (legacyData?.draft) {
          const legacyCandidate: DraftCandidate = {
            draft: legacyData.draft,
            updatedAt: legacyData.updatedAt ?? null,
            source: "legacy",
          };
          const selected = pickPreferredDraft(localCandidate, legacyCandidate) ?? legacyCandidate;
          if (selected.source !== "local") {
            writeLocalIntakeDraft(selected.draft, params.userId, normalizedEmail);
          }
          return selected.draft;
        }
      } catch {
        // swallow and use local fallback
      }
    }
    return localCandidate?.draft ?? null;
  }
}

export async function saveIntakeDraft(params: {
  userId?: string | null;
  email?: string | null;
  draft: IntakeDraft;
}): Promise<void> {
  const normalizedEmail = normalizeEmail(params.email);
  writeLocalIntakeDraft(params.draft, params.userId, normalizedEmail ?? params.email ?? null);
  if (!normalizedEmail) {
    return;
  }
  try {
    await postJSON<{ ok?: boolean }>(`/v1/intake/save-draft`, {
      email: normalizedEmail,
      draft: params.draft,
    });
    return;
  } catch (error) {
    if (error instanceof HttpError && (error.response.status === 404 || error.response.status === 401)) {
      try {
        await postLegacyJSON<{ ok?: boolean }>(`/v1/intake/save-draft`, {
          email: normalizedEmail,
          draft: params.draft,
        });
      } catch {
        // local draft already persisted
      }
      return;
    }
    try {
      await postLegacyJSON<{ ok?: boolean }>(`/v1/intake/save-draft`, {
        email: normalizedEmail,
        draft: params.draft,
      });
    } catch {
      // local draft already persisted
    }
    return;
  }
}

type IntakeSubmitResponse = {
  ok?: boolean;
  submittedAt?: string;
  submission?: IntakeSubmitInput;
};

export async function submitIntakeDraftLegacy(payload: IntakeSubmitInput): Promise<IntakeSubmitResponse> {
  return postJSON<IntakeSubmitResponse>(`/v1/intake/submit`, payload);
}
