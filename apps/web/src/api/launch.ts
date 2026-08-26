import { getJSON, postJSON } from "./http";
import { TEXAS_LAUNCH_REGION_KEY } from "../lib/launchRegion";

export type LaunchGateResponse = {
  allowed: boolean;
  mode: "IN_PILOT" | "OUT_OF_PILOT" | "UNKNOWN";
  pilotRegionName: string;
  reasonCodes: string[];
  riskFlags: string[];
  vpnLikely: boolean;
  riskScore: number;
  recommendedAction: "ALLOW" | "ALLOW_STEP_UP" | "WAITLIST";
  recommendedNextStep: "CONTINUE" | "REQUEST_GEO" | "JOIN_WAITLIST";
};

export type LaunchStatusDecision = {
  allowed: boolean;
  mode: "IN_PILOT" | "OUT_OF_PILOT" | "UNKNOWN";
  reason: string;
  needsWaitlist: boolean;
  inviteAccepted: boolean;
  riskFlags: string[];
  reasonCodes?: string[];
  recommendedNextStep?: "CONTINUE" | "REQUEST_GEO" | "JOIN_WAITLIST";
  pilotRegionName?: string;
};

export type LaunchStatus = {
  regionKey: string;
  name: string;
  mode: "WAITLIST_ONLY" | "INVITE_ONLY" | "PUBLIC";
  inviteRequired: boolean;
  radiusMiles: number;
};

export type LaunchGeoInput = {
  lat?: number | null;
  lng?: number | null;
  accuracyMeters?: number | null;
  zip?: string | null;
  city?: string | null;
  state?: string | null;
};

export type LaunchStatusInput = LaunchGeoInput & {
  inviteCode?: string | null;
};

export type WaitlistIntent = "serious_partnership" | "intentional_dating" | "not_sure_yet";

export type WaitlistInput = {
  email?: string | null;
  phone?: string | null;
  lat?: number | null;
  lng?: number | null;
  accuracyMeters?: number | null;
  zip?: string | null;
  city?: string | null;
  state?: string | null;
  source?: "landing" | "app" | "unknown";
  intent: WaitlistIntent;
  emailConsent: boolean;
};

export type WaitlistResponse = {
  ok: true;
  /** Set by the server when a stale waitlist form reaches a live region. */
  allowed?: boolean;
  mode?: "IN_PILOT" | "OUT_OF_PILOT" | "UNKNOWN";
  reason?: string;
  needsWaitlist?: boolean;
  recommendedNextStep?: "CONTINUE" | "REQUEST_GEO" | "JOIN_WAITLIST";
  reasonCodes?: string[];
  riskFlags?: string[];
  pilotRegionName?: string;
};

export type InviteValidationResponse = {
  valid: boolean;
  reason?: string | null;
  inviteId?: string | null;
  campaign?: {
    id: string;
    name: string;
    source: string;
    maxUses?: number | null;
    expiresAt?: string | null;
  } | null;
};

export async function geoCheck(input: LaunchGeoInput): Promise<LaunchGateResponse> {
  return postJSON<LaunchGateResponse>("/v1/launch/geo-check", input);
}

export async function checkLaunchStatus(input: LaunchStatusInput): Promise<LaunchStatusDecision> {
  return postJSON<LaunchStatusDecision>("/v1/launch/status", input);
}

export async function fetchLaunchStatus(regionKey = TEXAS_LAUNCH_REGION_KEY): Promise<LaunchStatus> {
  return getJSON<LaunchStatus>(`/v1/launch/status?region=${encodeURIComponent(regionKey)}`);
}

export async function joinWaitlist(input: WaitlistInput): Promise<WaitlistResponse> {
  return postJSON<WaitlistResponse>("/v1/launch/waitlist", input);
}

export async function validateInviteToken(token: string): Promise<InviteValidationResponse> {
  return postJSON<InviteValidationResponse>("/v1/invites/validate", { token });
}

export async function consumeInviteToken(token: string, userId: string): Promise<{ ok: true; inviteId?: string | null }> {
  return postJSON<{ ok: true; inviteId?: string | null }>("/v1/invites/consume", { token, userId });
}
