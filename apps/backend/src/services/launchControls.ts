import type { RegionLaunchConfig } from "../prismaClient";

import { getPilotActiveMemberCount, getPilotNewMemberCountToday } from "./pilotHealth";

export type LaunchControlReason =
  | "REGION_DISABLED"
  | "ADMITS_PAUSED"
  | "INVITES_PAUSED"
  | "NEW_MEMBER_CAP_REACHED"
  | "ACTIVE_MEMBER_CAP_REACHED";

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

export async function evaluateAdmissionControls(
  input: AdmissionControlInput,
): Promise<AdmissionControlResult> {
  const now = input.now ?? new Date();
  const [activeMembers, newMembersToday] = await Promise.all([
    getPilotActiveMemberCount(input.region.regionKey),
    getPilotNewMemberCountToday(input.region.regionKey, now),
  ]);

  let reason: LaunchControlReason | null = null;

  if (!input.region.regionEnabled) {
    reason = "REGION_DISABLED";
  } else if (input.path === "invite" && input.region.invitesPaused) {
    reason = "INVITES_PAUSED";
  } else if (input.path === "admit" && input.region.admitsPaused) {
    reason = "ADMITS_PAUSED";
  } else if (
    typeof input.region.newMemberDailyCap === "number" &&
    input.region.newMemberDailyCap > 0 &&
    newMembersToday >= input.region.newMemberDailyCap
  ) {
    reason = "NEW_MEMBER_CAP_REACHED";
  } else if (
    typeof input.region.activeMemberCap === "number" &&
    input.region.activeMemberCap > 0 &&
    activeMembers >= input.region.activeMemberCap
  ) {
    reason = "ACTIVE_MEMBER_CAP_REACHED";
  }

  return {
    blocked: reason !== null,
    reason,
    fallbackMessage: reason ? input.region.fallbackMessage ?? defaultMessageForReason(reason) : null,
    counts: {
      activeMembers,
      newMembersToday,
    },
  };
}
