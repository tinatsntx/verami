import { getJSON, postJSON, HttpError } from "./http";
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

export async function fetchIntakeDraft(params: {
  userId?: string | null;
  email?: string | null;
}): Promise<IntakeDraft | null> {
  const normalizedEmail = normalizeEmail(params.email);
  if (!normalizedEmail) {
    const local = readLocalIntakeDraft(params.userId, params.email ?? null);
    return local?.draft ?? null;
  }

  try {
    const query = encodeURIComponent(normalizedEmail);
    const data = await getJSON<IntakeDraftResponse>(`/v1/intake/draft?email=${query}`);
    if (data?.draft) {
      writeLocalIntakeDraft(data.draft, params.userId, normalizedEmail);
    }
    return data?.draft ?? null;
  } catch (error) {
    if (error instanceof HttpError && (error.response.status === 404 || error.response.status === 401)) {
      const local = readLocalIntakeDraft(params.userId, normalizedEmail);
      return local?.draft ?? null;
    }
    const local = readLocalIntakeDraft(params.userId, normalizedEmail);
    return local?.draft ?? null;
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
  } catch (error) {
    if (error instanceof HttpError && (error.response.status === 404 || error.response.status === 401)) {
      return;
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
