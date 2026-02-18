const RCFA_MEMBERSHIP_GATE_KEY = "verami:rcfa-membership-gate";
const MEMBERSHIP_SELECTION_KEY = "verami:membership-selection";

export type MembershipSelection = "FREE_CORE" | "FOUNDING" | "MEMBER";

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

export function setMembershipSelection(selection: MembershipSelection): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MEMBERSHIP_SELECTION_KEY, selection);
  } catch {
    // Ignore storage restrictions.
  }
}

export function getMembershipSelection(): MembershipSelection | null {
  if (typeof window === "undefined") return null;
  try {
    const value = window.localStorage.getItem(MEMBERSHIP_SELECTION_KEY);
    if (value === "FREE_CORE" || value === "FOUNDING" || value === "MEMBER") {
      return value;
    }
    return null;
  } catch {
    return null;
  }
}
