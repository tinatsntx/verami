import {
  getMemberJSON,
  postMemberJSON,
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

async function rcfaGet<T>(path: string): Promise<T> {
  return getMemberJSON<T>(path, { cache: "no-store" });
}

async function rcfaPost<T>(path: string, body?: unknown): Promise<T> {
  return postMemberJSON<T>(path, body);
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

export async function getRcfaStatus() {
  return rcfaGet<{ ok: true; latest: unknown | null; session: unknown | null }>("/v1/rcfa/status");
}
