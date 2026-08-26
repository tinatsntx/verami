export type LaunchGateMode = "IN_PILOT" | "OUT_OF_PILOT" | "UNKNOWN";

export type LaunchGateState = {
  mode: LaunchGateMode;
  allowed: boolean;
  checkedAt: number;
  userId?: string | null;
  /** Coarse server-issued state signal used for the first post-auth recheck. */
  verifiedState?: "TX";
  reasonCodes?: string[];
  riskFlags?: string[];
  vpnLikely?: boolean;
  riskScore?: number;
  recommendedAction?: "ALLOW" | "ALLOW_STEP_UP" | "WAITLIST";
  inviteRequired?: boolean;
  inviteTokenPresent?: boolean;
};

const STORAGE_KEY = "verami:launch-gate";
const DEFAULT_TTL_MS = 12 * 60 * 60 * 1000;

export const readLaunchGateState = (): LaunchGateState | null => {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as LaunchGateState;
    if (!parsed || typeof parsed !== "object") return null;
    if (!parsed.mode || typeof parsed.checkedAt !== "number") return null;
    return parsed;
  } catch {
    return null;
  }
};

export const writeLaunchGateState = (state: LaunchGateState) => {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
};

export const clearLaunchGateState = () => {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(STORAGE_KEY);
};

export const isLaunchGateFresh = (state: LaunchGateState | null, ttlMs = DEFAULT_TTL_MS): boolean => {
  if (!state) return false;
  return Date.now() - state.checkedAt < ttlMs;
};
