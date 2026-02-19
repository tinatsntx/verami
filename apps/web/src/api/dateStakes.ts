import { postJSON } from "./http";

export type DateStakeStatus =
  | "pending"
  | "authorized"
  | "released_both"
  | "released_one"
  | "failed";

export type DateStake = {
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
};

type StakeResponse = {
  ok: boolean;
  stake: DateStake;
  orderId?: string;
  authorizationId?: string;
  approvalUrl?: string;
  requiresApproval?: boolean;
};

export async function initiateDateStake(payload: {
  matchId: string;
  initiatorId: string;
  counterpartId: string;
  amountCents: number;
  graceWindowHours: number;
  currency?: string;
  initiatorOptIn?: boolean;
  counterpartOptIn?: boolean;
}): Promise<StakeResponse> {
  return postJSON<StakeResponse>("/api/date-stakes/initiate", payload);
}

export async function authorizeDateStake(
  id: string,
  userId?: string,
  options?: { orderId?: string; payerId?: string },
): Promise<StakeResponse> {
  return postJSON<StakeResponse>(`/api/date-stakes/${id}/authorize-paypal`, {
    userId,
    orderId: options?.orderId,
    payerId: options?.payerId,
  });
}

export async function cancelDateStake(id: string, userId?: string, grace?: boolean): Promise<StakeResponse> {
  return postJSON<StakeResponse>(`/api/date-stakes/${id}/cancel`, { userId, grace: Boolean(grace) });
}

export async function completeDateStake(id: string, params: { userId?: string; bothShow?: boolean; grace?: boolean }) {
  return postJSON<StakeResponse>(`/api/date-stakes/${id}/complete`, {
    userId: params.userId,
    bothShow: params.bothShow,
    grace: params.grace,
  });
}
