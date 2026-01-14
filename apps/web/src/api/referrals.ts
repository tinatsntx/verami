import { getPrimaryJSON, postPrimaryJSON } from "./http";

export type ReferralCounts = {
  pending: number;
  accepted: number;
  qualified: number;
  revoked: number;
};

export type ReferralConfig = {
  foundingMonths: number;
  referralMonths: number;
  annualReferralCap: number;
};

export type ReferralSummary = {
  ok: boolean;
  accepted: boolean;
  membershipActiveUntil: string | null;
  membershipStatus: string | null;
  counts: ReferralCounts;
  monthsEarned: number;
  capRemaining: number;
  config: ReferralConfig;
  inviteToken: string | null;
  inviteUrl: string | null;
};

export type ReferralInviteResponse = {
  ok: boolean;
  inviteId: string;
  inviteToken: string;
  inviteUrl: string;
};

export const fetchReferralSummary = (): Promise<ReferralSummary> => {
  return getPrimaryJSON<ReferralSummary>("/v1/referrals/me");
};

export const createReferralInvite = (): Promise<ReferralInviteResponse> => {
  return postPrimaryJSON<ReferralInviteResponse>("/v1/referrals/create-invite", {});
};
