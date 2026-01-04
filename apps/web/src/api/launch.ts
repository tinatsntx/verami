import { postJSON } from "./http";

export type LaunchGateResponse = {
  allowed: boolean;
  mode: "IN_PILOT" | "OUT_OF_PILOT" | "UNKNOWN";
  pilotRegionName: string;
  reasonCodes: string[];
  riskFlags: string[];
  recommendedNextStep: "CONTINUE" | "REQUEST_GEO" | "JOIN_WAITLIST";
};

export type LaunchGeoInput = {
  lat?: number | null;
  lng?: number | null;
  accuracyMeters?: number | null;
  zip?: string | null;
};

export type WaitlistInput = {
  email?: string | null;
  phone?: string | null;
  lat?: number | null;
  lng?: number | null;
  zip?: string | null;
  source?: "landing" | "app" | "unknown";
};

export async function geoCheck(input: LaunchGeoInput): Promise<LaunchGateResponse> {
  return postJSON<LaunchGateResponse>("/v1/launch/geo-check", input);
}

export async function joinWaitlist(input: WaitlistInput): Promise<{ ok: true }> {
  return postJSON<{ ok: true }>("/v1/launch/waitlist", input);
}
