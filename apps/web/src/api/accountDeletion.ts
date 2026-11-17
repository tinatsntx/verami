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
  holdActive: boolean;
  holdReason?: string | null;
  billingStatus: string;
  /** Set while a due deletion waits for an open Date Stake or a failed PayPal cancel; null otherwise. */
  postponement?: { reason: "open_stake" | "subscription_cancel_failed"; nextCheckAt: string } | null;
  /** "paypal" while the member has a PayPal subscription that can still bill. */
  subscriptionNotice?: "paypal" | null;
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

type ReauthPayload = {
  confirmText?: string;
  password?: string;
  totp?: string;
  intent?: "deletion" | "export" | "cancel_deletion";
};

export async function issueDeletionReauth(payload: ReauthPayload): Promise<DeletionReauthProof> {
  const response = await postJSON<ApiResponse<DeletionReauthProof>>(
    "/v1/account/deletion-requests/reauth",
    payload,
  );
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

export type DataExportStatus = {
  jobId: string;
  status: string;
  expiresAt?: string;
  downloadToken?: string | null;
};

export async function fetchDataExportStatus(): Promise<DataExportStatus | null> {
  const response = await getJSON<ApiResponse<DataExportStatus | null>>("/v1/account/deletion-export");
  return unwrap(response) ?? null;
}

export async function requestDataExport(proof: DeletionReauthProof): Promise<DataExportStatus> {
  const response = await postJSON<ApiResponse<DataExportStatus>>(
    "/v1/account/deletion-export",
    {},
    { headers: reauthHeaders(proof) },
  );
  return unwrap(response);
}

export async function downloadDataExport(token: string): Promise<Blob> {
  const response = await fetch(`/v1/account/deletion-export/download/${token}`, {
    credentials: "include",
  });
  if (!response.ok) {
    throw new Error("DOWNLOAD_FAILED");
  }
  return response.blob();
}
