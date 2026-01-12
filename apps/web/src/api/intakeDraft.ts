import { backendRequest, BackendError } from "./backendClient";
import { readLocalIntakeDraft, writeLocalIntakeDraft } from "./intakeStorage";
import type { IntakeDraft, IntakeSubmitInput } from "../schemas/intake";

type IntakeDraftResponse = {
  ok?: boolean;
  draft?: IntakeDraft | null;
  updatedAt?: string | null;
};

export async function fetchIntakeDraft(params: {
  userId?: string | null;
  email?: string | null;
}): Promise<IntakeDraft | null> {
  if (!params.email) {
    const local = readLocalIntakeDraft(params.userId, params.email);
    return local?.draft ?? null;
  }

  try {
    const query = encodeURIComponent(params.email);
    const data = await backendRequest<IntakeDraftResponse>(`/v1/intake/draft?email=${query}`);
    if (data?.draft) {
      writeLocalIntakeDraft(data.draft, params.userId, params.email);
    }
    return data?.draft ?? null;
  } catch (error) {
    if (error instanceof BackendError && (error.status === 404 || error.status === 401)) {
      const local = readLocalIntakeDraft(params.userId, params.email);
      return local?.draft ?? null;
    }
    const local = readLocalIntakeDraft(params.userId, params.email);
    return local?.draft ?? null;
  }
}

export async function saveIntakeDraft(params: {
  userId?: string | null;
  email?: string | null;
  draft: IntakeDraft;
}): Promise<void> {
  writeLocalIntakeDraft(params.draft, params.userId, params.email);
  if (!params.email) {
    return;
  }
  try {
    await backendRequest<{ ok?: boolean }>(`/v1/intake/save-draft`, {
      method: "POST",
      jsonBody: {
        email: params.email,
        draft: params.draft,
      },
    });
  } catch (error) {
    if (error instanceof BackendError && (error.status === 404 || error.status === 401)) {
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
  return backendRequest<IntakeSubmitResponse>(`/v1/intake/submit`, {
    method: "POST",
    jsonBody: payload,
  });
}
