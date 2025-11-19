import { getJSON, postJSON } from "./http";

export type AccountDeletionPhase = "none" | "scheduled" | "pending" | "in_progress" | "complete" | "blocked" | "cancelled";

export type AccountDeletionState = {
  status: "none" | "pending" | "in_progress" | "cancelled" | "completed" | "blocked";
  phase: AccountDeletionPhase;
  requestId?: string;
  force: boolean;
  requestedAt?: string;
  executableAt?: string;
  startedAt?: string;
  completedAt?: string;
  cancelledAt?: string;
  blockedAt?: string;
  gracePeriodHours: number;
  accountStatus: string;
};

export type DeletionReauthProof = {
  timestamp: number;
  signature: string;
};

type ApiResponse<T> = { data?: T };

function unwrap<T>(payload: ApiResponse<T>): T {
  if (!payload || typeof payload !== "object") {
    return undefined as T;
  }
  return payload.data as T;
}

function reauthHeaders(proof: DeletionReauthProof) {
  return {
    "X-Session-Reauth": String(proof.timestamp),
    "X-Session-Reauth-Signature": proof.signature,
  };
}

export async function fetchAccountDeletionState(): Promise<AccountDeletionState | null> {
  const response = await getJSON<ApiResponse<AccountDeletionState>>("/v1/account/deletion-requests/current");
  return unwrap(response) ?? null;
}

export async function issueDeletionReauth(confirmText: string): Promise<DeletionReauthProof> {
  const response = await postJSON<ApiResponse<DeletionReauthProof>>("/v1/account/deletion-requests/reauth", { confirmText });
  return unwrap(response);
}

export async function requestAccountDeletion(
  payload: { reason?: string },
  proof: DeletionReauthProof,
): Promise<AccountDeletionState> {
  const response = await postJSON<ApiResponse<AccountDeletionState>>(
    "/v1/account/deletion-requests",
    payload,
    { headers: reauthHeaders(proof) },
  );
  return unwrap(response);
}

export async function cancelAccountDeletion(proof: DeletionReauthProof): Promise<AccountDeletionState> {
  const response = await postJSON<ApiResponse<AccountDeletionState>>(
    "/v1/account/deletion-requests/cancel",
    {},
    { headers: reauthHeaders(proof) },
  );
  return unwrap(response);
}
