import { API_URL } from "../services/config";

export type DateStakeStatus =
  | "pending"
  | "authorized"
  | "released_both"
  | "released_one"
  | "failed";

export interface DateStake {
  id: string;
  matchId: string;
  initiatorId: string;
  counterpartId: string;
  amountCents: number;
  currency: string;
  status: DateStakeStatus;
  paypalOrderId?: string | null;
  paypalAuthorizationId?: string | null;
  graceWindowHours: number;
  ruleOutcome?: string | null;
  noShowUserId?: string | null;
  createdAt?: string;
  updatedAt?: string;
  authorizedAt?: string | null;
  releasedAt?: string | null;
  completedAt?: string | null;
}

type JsonResponse<T> = { ok: boolean; error?: string; stake?: T; [key: string]: any };

async function jsonPost<T>(path: string, body: Record<string, unknown>): Promise<JsonResponse<T>> {
  const response = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(body),
  });

  const data = (await response.json()) as JsonResponse<T>;
  if (!response.ok || data.ok === false) {
    const message = data.error || `Request failed with ${response.status}`;
    throw new Error(message);
  }
  return data;
}

export interface InitiateStakeInput {
  matchId: string;
  initiatorId: string;
  counterpartId: string;
  amountCents: number;
  currency?: string;
  graceWindowHours: number;
  initiatorOptIn?: boolean;
  counterpartOptIn?: boolean;
}

export async function initiateDateStake(input: InitiateStakeInput) {
  return jsonPost<DateStake>("/api/date-stakes/initiate", input);
}

export async function authorizeDateStake(id: string, userId?: string) {
  return jsonPost<DateStake>(`/api/date-stakes/${id}/authorize-paypal`, {
    userId,
  });
}

export async function cancelDateStake(id: string, userId?: string, grace?: boolean) {
  return jsonPost<DateStake>(`/api/date-stakes/${id}/cancel`, {
    userId,
    grace: Boolean(grace),
  });
}

export async function completeDateStake(params: {
  id: string;
  userId?: string;
  bothShow?: boolean;
  grace?: boolean;
  noShowUserId?: string | null;
}) {
  return jsonPost<DateStake>(`/api/date-stakes/${params.id}/complete`, {
    userId: params.userId,
    bothShow: params.bothShow,
    grace: params.grace,
    noShowUserId: params.noShowUserId,
  });
}

export async function confirmShowDateStake(id: string, userId?: string) {
  return jsonPost<DateStake>(`/api/date-stakes/${id}/confirm-show`, {
    userId,
  });
}
