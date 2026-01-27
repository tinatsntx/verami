import { getJSON, postJSON } from "./http";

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

export async function startRcfa(form: "QUICK" | "FULL" = "QUICK") {
  return postJSON<{ ok: true; session: RcfaSessionPayload }>("/v1/rcfa/start", { form });
}

export async function submitRcfa(
  sessionId: string,
  itemId: string,
  response: Record<string, unknown>,
  responseTimeMs?: number,
) {
  return postJSON<{ ok: true; session: RcfaSessionPayload }>("/v1/rcfa/submit", {
    sessionId,
    itemId,
    response,
    responseTimeMs,
  });
}

export async function skipRcfa() {
  return postJSON<{ ok: true }>("/v1/rcfa/skip", {});
}

export async function getRcfaStatus() {
  return getJSON<{ ok: true; latest: unknown | null; session: unknown | null }>("/v1/rcfa/status");
}
