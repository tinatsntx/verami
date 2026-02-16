const RCFA_MEMBERSHIP_GATE_KEY = "verami:rcfa-membership-gate";

export function markMembershipGateRequired(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(RCFA_MEMBERSHIP_GATE_KEY, "1");
  } catch {
    // Ignore storage restrictions.
  }
}

export function clearMembershipGateRequired(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(RCFA_MEMBERSHIP_GATE_KEY);
  } catch {
    // Ignore storage restrictions.
  }
}

export function isMembershipGateRequired(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(RCFA_MEMBERSHIP_GATE_KEY) === "1";
  } catch {
    return false;
  }
}
