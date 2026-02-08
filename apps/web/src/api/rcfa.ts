import {
  HttpError,
  getLegacyJSON,
  getPrimaryJSON,
  postLegacyJSON,
  postPrimaryJSON,
} from "./http";

export type RcfaClientItem = {
  id: string;
  format: string;
  stem: string;
  required: boolean;
  allowNotApplicable: boolean;
  options?: string[];
  optionA?: string;
  optionB?: string;
  labels?: { A?: string; B?: string };
};

export type RcfaSessionPayload = {
  sessionId: string;
  form: "QUICK" | "FULL";
  status: string;
  item: RcfaClientItem | null;
  totalItems: number;
  answered: number;
  recheckSuggested: boolean;
  completed: boolean;
};

type RcfaBackend = "primary" | "legacy";

let preferredBackend: RcfaBackend | null = null;

function shouldFallback(error: unknown): boolean {
  if (!(error instanceof HttpError)) {
    return true;
  }
  const status = error.response.status;
  return status === 401 || status === 403 || status === 404 || status >= 500;
}

function orderedBackends(): RcfaBackend[] {
  if (preferredBackend === "primary") {
    return ["primary", "legacy"];
  }
  if (preferredBackend === "legacy") {
    return ["legacy", "primary"];
  }
  return ["primary", "legacy"];
}

async function rcfaGet<T>(path: string): Promise<T> {
  let lastError: unknown;
  for (const backend of orderedBackends()) {
    try {
      const data =
        backend === "primary"
          ? await getPrimaryJSON<T>(path, { cache: "no-store" })
          : await getLegacyJSON<T>(path, { cache: "no-store" });
      preferredBackend = backend;
      return data;
    } catch (error) {
      lastError = error;
      if (!shouldFallback(error)) {
        throw error;
      }
    }
  }
  throw lastError;
}

async function rcfaPost<T>(path: string, body?: unknown): Promise<T> {
  let lastError: unknown;
  for (const backend of orderedBackends()) {
    try {
      const data =
        backend === "primary"
          ? await postPrimaryJSON<T>(path, body)
          : await postLegacyJSON<T>(path, body);
      preferredBackend = backend;
      return data;
    } catch (error) {
      lastError = error;
      if (!shouldFallback(error)) {
        throw error;
      }
    }
  }
  throw lastError;
}

export async function startRcfa(form: "QUICK" | "FULL" = "QUICK") {
  return rcfaPost<{ ok: true; session: RcfaSessionPayload }>("/v1/rcfa/start", { form });
}

export async function submitRcfa(
  sessionId: string,
  itemId: string,
  response: Record<string, unknown>,
  responseTimeMs?: number,
) {
  return rcfaPost<{ ok: true; session: RcfaSessionPayload }>("/v1/rcfa/submit", {
    sessionId,
    itemId,
    response,
    responseTimeMs,
  });
}

export async function skipRcfa() {
  return rcfaPost<{ ok: true }>("/v1/rcfa/skip", {});
}

export async function getRcfaStatus() {
  return rcfaGet<{ ok: true; latest: unknown | null; session: unknown | null }>("/v1/rcfa/status");
}
