import type { LaunchAccessMode, RegionLaunchConfig } from "../prismaClient";

import { getPilotActiveMemberCount, getPilotNewMemberCountToday } from "./pilotHealth";
import { projectEffectiveRegionLaunchConfig } from "./launchConfig";

export type LaunchControlReason =
  | "REGION_DISABLED"
  | "ADMITS_PAUSED"
  | "INVITES_PAUSED"
  | "NEW_MEMBER_CAP_REACHED"
  | "ACTIVE_MEMBER_CAP_REACHED";

export type EffectivePilotMode =
  | "internal_only"
  | "invite_only_small_cohort"
  | "invite_only_expanded"
  | "waitlist_only"
  | "pilot_paused"
  | "public_open";

export type PilotLaunchStateSummary = {
  effectiveMode: EffectivePilotMode;
  label: string;
  admissionsOpen: boolean;
  invitesOpen: boolean;
  reasons: string[];
  thresholds: {
    internalOnlyCap: number;
    smallCohortCap: number;
    internalDailyCap: number;
    smallCohortDailyCap: number;
    expandedDailyCap: number;
    expandedActiveCap: number;
  };
};

export type LaunchControlPreset = {
  effectiveMode: Exclude<EffectivePilotMode, "public_open">;
  mode: LaunchAccessMode;
  regionEnabled: boolean;
  admitsPaused: boolean;
  invitesPaused: boolean;
  newMemberDailyCap: number | null;
  activeMemberCap: number | null;
  fallbackMessage: string | null;
};

type AdmissionControlInput = {
  region: RegionLaunchConfig;
  path: "admit" | "invite";
  now?: Date;
};

type AdmissionControlResult = {
  blocked: boolean;
  reason: LaunchControlReason | null;
  fallbackMessage: string | null;
  counts: {
    activeMembers: number;
    newMembersToday: number;
  };
};

type PilotLaunchStateInput = Pick<
  RegionLaunchConfig,
  | "mode"
  | "regionEnabled"
  | "admitsPaused"
  | "invitesPaused"
  | "newMemberDailyCap"
  | "activeMemberCap"
  | "fallbackMessage"
>;

function defaultMessageForReason(reason: LaunchControlReason): string {
  switch (reason) {
    case "REGION_DISABLED":
      return "This pilot region is temporarily unavailable.";
    case "ADMITS_PAUSED":
      return "New member admits are paused right now.";
    case "INVITES_PAUSED":
      return "New invitations are paused right now.";
    case "NEW_MEMBER_CAP_REACHED":
      return "Today's admit limit has been reached.";
    case "ACTIVE_MEMBER_CAP_REACHED":
      return "This pilot cohort is full right now.";
  }
}

function parseThreshold(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function getPilotModeThresholds() {
  return {
    internalOnlyCap: parseThreshold("PILOT_INTERNAL_ONLY_CAP", 10),
    smallCohortCap: parseThreshold("PILOT_SMALL_COHORT_CAP", 75),
    internalDailyCap: parseThreshold("PILOT_INTERNAL_ONLY_DAILY_CAP", 2),
    smallCohortDailyCap: parseThreshold("PILOT_SMALL_COHORT_DAILY_CAP", 8),
    expandedDailyCap: parseThreshold("PILOT_EXPANDED_DAILY_CAP", 25),
    expandedActiveCap: parseThreshold("PILOT_EXPANDED_ACTIVE_CAP", 250),
  };
}

function labelForEffectiveMode(mode: EffectivePilotMode): string {
  switch (mode) {
    case "internal_only":
      return "Internal only";
    case "invite_only_small_cohort":
      return "Invite only · small cohort";
    case "invite_only_expanded":
      return "Invite only · expanded";
    case "waitlist_only":
      return "Waitlist only";
    case "pilot_paused":
      return "Pilot paused";
    case "public_open":
      return "Public open";
  }
}

function buildFallbackMessage(
  mode: Exclude<EffectivePilotMode, "public_open">,
  existing: string | null,
): string | null {
  if (existing?.trim()) {
    return existing.trim();
  }
  switch (mode) {
    case "internal_only":
      return "Pilot access is limited while we validate internal operations.";
    case "invite_only_small_cohort":
      return "Pilot access is limited while we pace a small invite-only cohort.";
    case "invite_only_expanded":
      return "Pilot access is invite-only while we expand cautiously.";
    case "waitlist_only":
      return "Pilot admissions are routed to the waitlist while we manage capacity.";
    case "pilot_paused":
      return "Pilot admissions are paused while we validate launch health.";
  }
}

export function summarizePilotLaunchState(
  region: PilotLaunchStateInput,
  counts: { activeMembers: number; newMembersToday: number },
): PilotLaunchStateSummary {
  const thresholds = getPilotModeThresholds();
  const reasons: string[] = [];

  if (!region.regionEnabled) {
    reasons.push("Region is disabled, so new admissions are blocked.");
  }
  if (region.admitsPaused) {
    reasons.push("New admits are paused.");
  }
  if (region.invitesPaused) {
    reasons.push("Invite issuance is paused.");
  }
  if (region.mode === "WAITLIST_ONLY") {
    reasons.push("Launch gate is routing new demand to the waitlist.");
  }
  if (region.mode === "PUBLIC") {
    reasons.push("Raw launch mode is PUBLIC; expansion should not continue without signoff.");
  }

  const classifier =
    region.activeMemberCap ??
    region.newMemberDailyCap ??
    Math.max(counts.activeMembers, counts.newMembersToday, 0);

  let effectiveMode: EffectivePilotMode;
  if (!region.regionEnabled || (region.admitsPaused && region.invitesPaused)) {
    effectiveMode = "pilot_paused";
  } else if (region.mode === "WAITLIST_ONLY") {
    effectiveMode = "waitlist_only";
  } else if (region.mode === "PUBLIC") {
    effectiveMode = "public_open";
  } else if (classifier <= thresholds.internalOnlyCap) {
    effectiveMode = "internal_only";
  } else if (classifier <= thresholds.smallCohortCap) {
    effectiveMode = "invite_only_small_cohort";
  } else {
    effectiveMode = "invite_only_expanded";
  }

  return {
    effectiveMode,
    label: labelForEffectiveMode(effectiveMode),
    admissionsOpen: region.regionEnabled && !region.admitsPaused && region.mode !== "WAITLIST_ONLY",
    invitesOpen: region.regionEnabled && !region.invitesPaused && region.mode === "INVITE_ONLY",
    reasons,
    thresholds,
  };
}

export function buildLaunchControlPreset(
  region: PilotLaunchStateInput,
  effectiveMode: Exclude<EffectivePilotMode, "public_open">,
): LaunchControlPreset {
  const thresholds = getPilotModeThresholds();

  switch (effectiveMode) {
    case "internal_only":
      return {
        effectiveMode,
        mode: "INVITE_ONLY",
        regionEnabled: true,
        admitsPaused: false,
        invitesPaused: false,
        newMemberDailyCap: thresholds.internalDailyCap,
        activeMemberCap: thresholds.internalOnlyCap,
        fallbackMessage: buildFallbackMessage(effectiveMode, region.fallbackMessage),
      };
    case "invite_only_small_cohort":
      return {
        effectiveMode,
        mode: "INVITE_ONLY",
        regionEnabled: true,
        admitsPaused: false,
        invitesPaused: false,
        newMemberDailyCap: thresholds.smallCohortDailyCap,
        activeMemberCap: thresholds.smallCohortCap,
        fallbackMessage: buildFallbackMessage(effectiveMode, region.fallbackMessage),
      };
    case "invite_only_expanded":
      return {
        effectiveMode,
        mode: "INVITE_ONLY",
        regionEnabled: true,
        admitsPaused: false,
        invitesPaused: false,
        newMemberDailyCap:
          region.newMemberDailyCap && region.newMemberDailyCap > thresholds.smallCohortDailyCap
            ? region.newMemberDailyCap
            : thresholds.expandedDailyCap,
        activeMemberCap:
          region.activeMemberCap && region.activeMemberCap > thresholds.smallCohortCap
            ? region.activeMemberCap
            : thresholds.expandedActiveCap,
        fallbackMessage: buildFallbackMessage(effectiveMode, region.fallbackMessage),
      };
    case "waitlist_only":
      return {
        effectiveMode,
        mode: "WAITLIST_ONLY",
        regionEnabled: true,
        admitsPaused: false,
        invitesPaused: false,
        newMemberDailyCap: region.newMemberDailyCap,
        activeMemberCap: region.activeMemberCap,
        fallbackMessage: buildFallbackMessage(effectiveMode, region.fallbackMessage),
      };
    case "pilot_paused":
      return {
        effectiveMode,
        mode: region.mode === "WAITLIST_ONLY" ? "WAITLIST_ONLY" : "INVITE_ONLY",
        regionEnabled: false,
        admitsPaused: true,
        invitesPaused: true,
        newMemberDailyCap: region.newMemberDailyCap,
        activeMemberCap: region.activeMemberCap,
        fallbackMessage: buildFallbackMessage(effectiveMode, region.fallbackMessage),
      };
  }
}

export async function evaluateAdmissionControls(
  input: AdmissionControlInput,
): Promise<AdmissionControlResult> {
  const now = input.now ?? new Date();
  // Admission controls are operator-facing state.  Always evaluate the
  // member-facing decision against the effective region projection so a
  // stale/paused/capped Texas row cannot turn away a Texas registrant or
  // returning member.  Non-Texas regions retain their configured behavior.
  const region = projectEffectiveRegionLaunchConfig(input.region);
  if (region.regionKey === "texas") {
    // Texas is always open for member-facing admission.  Do not even touch
    // KPI/count storage on this path: a metrics outage must not become an
    // accidental registration or login outage.
    return {
      blocked: false,
      reason: null,
      fallbackMessage: null,
      counts: {
        activeMembers: 0,
        newMembersToday: 0,
      },
    };
  }

  const [activeMembers, newMembersToday] = await Promise.all([
    getPilotActiveMemberCount(region.regionKey),
    getPilotNewMemberCountToday(region.regionKey, now),
  ]);

  let reason: LaunchControlReason | null = null;

  if (!region.regionEnabled) {
    reason = "REGION_DISABLED";
  } else if (input.path === "invite" && region.invitesPaused) {
    reason = "INVITES_PAUSED";
  } else if (input.path === "admit" && region.admitsPaused) {
    reason = "ADMITS_PAUSED";
  } else if (
    typeof region.newMemberDailyCap === "number" &&
    region.newMemberDailyCap > 0 &&
    newMembersToday >= region.newMemberDailyCap
  ) {
    reason = "NEW_MEMBER_CAP_REACHED";
  } else if (
    typeof region.activeMemberCap === "number" &&
    region.activeMemberCap > 0 &&
    activeMembers >= region.activeMemberCap
  ) {
    reason = "ACTIVE_MEMBER_CAP_REACHED";
  }

  return {
    blocked: reason !== null,
    reason,
    fallbackMessage: reason ? region.fallbackMessage ?? defaultMessageForReason(reason) : null,
    counts: {
      activeMembers,
      newMembersToday,
    },
  };
}
