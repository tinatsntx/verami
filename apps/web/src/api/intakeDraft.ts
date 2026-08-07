import { getJSON, postJSON, HttpError } from './http';
import {
  clearAllLocalIntakeDrafts,
  readLocalIntakeDraft,
  writeLocalIntakeDraft,
} from './intakeStorage';
import type { IntakeDraft, IntakeSubmitInput } from '../schemas/intake';

type IntakeDraftResponse = {
  ok?: boolean;
  draft?: IntakeDraft | null;
  currentStep?: string | null;
  status?: string | null;
  updatedAt?: string | null;
};

const normalizeEmail = (email?: string | null): string | null => {
  if (typeof email !== 'string') return null;
  const trimmed = email.trim().toLowerCase();
  return trimmed.length ? trimmed : null;
};

type DraftCandidate = {
  draft: IntakeDraft;
  updatedAt?: string | null;
  source: 'local' | 'primary';
};

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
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
  if (typeof value === 'string') return value.trim().length > 0;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.some((item) => hasMeaningfulValue(item));
  if (typeof value === 'object')
    return Object.values(value as Record<string, unknown>).some((entry) =>
      hasMeaningfulValue(entry),
    );
  return false;
}

function hasMeaningfulDraftData(draft: IntakeDraft): boolean {
  const { account: _account, ...rest } = draft;
  return hasMeaningfulValue(rest);
}

function accountSignalScore(draft: IntakeDraft): number {
  const email = typeof draft.account?.email === 'string' ? draft.account.email.trim() : '';
  const phone = typeof draft.account?.phone === 'string' ? draft.account.phone.trim() : '';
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
  authenticated?: boolean;
}): Promise<IntakeDraft | null> {
  const authenticated = params.authenticated || Boolean(params.userId);
  if (authenticated) {
    // Durable account-owned drafts are the only source of truth after sign-in.
    // Purge legacy browser copies so sensitive intake answers are not retained
    // on a shared device or revived after a server-side delete.
    clearAllLocalIntakeDrafts();
    const data = await getJSON<IntakeDraftResponse>(`/v1/intake/draft`);
    return data?.draft ?? null;
  }

  const normalizedEmail = normalizeEmail(params.email);
  const local = readLocalIntakeDraft(params.userId, normalizedEmail ?? params.email ?? null);
  const localCandidate: DraftCandidate | null = local?.draft
    ? {
        draft: local.draft,
        updatedAt: local.updatedAt,
        source: 'local',
      }
    : null;

  if (!params.userId && !normalizedEmail) {
    return localCandidate?.draft ?? null;
  }

  try {
    const data = await getJSON<IntakeDraftResponse>(`/v1/intake/draft`);
    const primaryCandidate: DraftCandidate | null = data?.draft
      ? {
          draft: data.draft,
          updatedAt: data.updatedAt ?? null,
          source: 'primary',
        }
      : null;
    // A reachable authenticated account owns the durable server record. Local
    // storage remains a recovery fallback only when no server draft exists.
    const selected = pickPreferredDraft(localCandidate, primaryCandidate);
    if (selected) {
      if (selected.source !== 'local') {
        writeLocalIntakeDraft(selected.draft, params.userId, normalizedEmail);
      }
      return selected.draft;
    }

    return null;
  } catch (error) {
    if (
      error instanceof HttpError &&
      (error.response.status === 404 || error.response.status === 401)
    ) {
      return localCandidate?.draft ?? null;
    }
    return localCandidate?.draft ?? null;
  }
}

export async function saveIntakeDraft(params: {
  userId?: string | null;
  email?: string | null;
  draft: IntakeDraft;
  currentStep?: string;
  authenticated?: boolean;
}): Promise<void> {
  const normalizedEmail = normalizeEmail(params.email);
  const authenticated = params.authenticated || Boolean(params.userId);
  if (!authenticated) {
    writeLocalIntakeDraft(params.draft, undefined, normalizedEmail ?? params.email ?? null);
    return;
  }

  clearAllLocalIntakeDrafts();
  await postJSON<{ ok?: boolean }>(`/v1/intake/save-draft`, {
    draft: params.draft,
    currentStep: params.currentStep,
  });
}

type IntakeSubmitResponse = {
  ok?: boolean;
  submittedAt?: string;
  submission?: IntakeSubmitInput;
};

export async function submitIntakeDraftLegacy(
  payload: IntakeSubmitInput,
): Promise<IntakeSubmitResponse> {
  return postJSON<IntakeSubmitResponse>(`/v1/intake/submit`, payload);
}
