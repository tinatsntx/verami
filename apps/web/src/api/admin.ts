import { HttpError } from "./http";
import type { AccountDeletionState, DataExportStatus } from "./accountDeletion";

export type AdminUserRecord = {
  id: string;
  email: string;
  displayName: string | null;
  phoneNumber: string | null;
  accountStatus: string;
  deletionHold: boolean;
  deletionHoldReason?: string | null;
  billingStatus: string;
  deletionRequestedAt?: string | null;
  deletionExecutableAt?: string | null;
  deletedAt?: string | null;
};

export type AdminAccountPayload = {
  user: AdminUserRecord;
  deletionState: AccountDeletionState;
  audit: Array<{
    id: string;
    event: string;
    payload: unknown;
    createdAt: string;
  }>;
  exportStatus?: DataExportStatus | null;
};

type AdminResponse<T> = { data: T };

async function adminFetch<T>(token: string, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: "include",
    ...init,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...(init?.headers as Record<string, string>),
      "X-Admin-Token": token
    }
  });
  if (!response.ok) {
    throw new HttpError(response);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  const json = (await response.json()) as AdminResponse<T>;
  return json.data;
}

export function adminSearchAccount(token: string, query: string) {
  const params = new URLSearchParams({ query });
  return adminFetch<AdminAccountPayload>(token, `/admin/accounts/search?${params.toString()}`);
}

export function adminForceDelete(token: string, userId: string, reason?: string) {
  return adminFetch<AccountDeletionState>(token, `/admin/accounts/${userId}/force-delete`, {
    method: "POST",
    body: JSON.stringify({ reason })
  });
}

export function adminCancelDeletion(token: string, userId: string) {
  return adminFetch<AccountDeletionState>(token, `/admin/accounts/${userId}/cancel`, {
    method: "POST"
  });
}

export function adminSetLegalHold(token: string, userId: string, reason: string) {
  return adminFetch(token, `/admin/accounts/${userId}/legal-hold`, {
    method: "POST",
    body: JSON.stringify({ reason })
  });
}

export function adminRemoveLegalHold(token: string, userId: string) {
  return adminFetch(token, `/admin/accounts/${userId}/legal-hold`, {
    method: "DELETE"
  });
}

export function adminUpdateBilling(token: string, userId: string, status: string) {
  return adminFetch(token, `/admin/accounts/${userId}/billing`, {
    method: "POST",
    body: JSON.stringify({ status })
  });
}

export function adminFetchAudit(token: string, userId: string) {
  return adminFetch<Array<{ id: string; event: string; payload: unknown; createdAt: string }>>(
    token,
    `/admin/accounts/${userId}/audit`
  );
}
