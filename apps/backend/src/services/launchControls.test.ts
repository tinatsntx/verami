import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildLaunchControlPreset,
  evaluateAdmissionControls,
  summarizePilotLaunchState,
} from "./launchControls";
import { getPilotActiveMemberCount, getPilotNewMemberCountToday } from "./pilotHealth";

vi.mock("./pilotHealth", () => ({
  getPilotActiveMemberCount: vi.fn(),
  getPilotNewMemberCountToday: vi.fn(),
}));

const activeMemberCountMock = vi.mocked(getPilotActiveMemberCount);
const newMemberCountMock = vi.mocked(getPilotNewMemberCountToday);

const baseRegion = {
  regionKey: "dfw",
  regionEnabled: true,
  admitsPaused: false,
  invitesPaused: false,
  newMemberDailyCap: null,
  activeMemberCap: null,
  fallbackMessage: null,
} as const;

describe("evaluateAdmissionControls", () => {
  beforeEach(() => {
    activeMemberCountMock.mockReset();
    newMemberCountMock.mockReset();
    activeMemberCountMock.mockResolvedValue(0);
    newMemberCountMock.mockResolvedValue(0);
  });

  it("blocks invite issuance when invite pause is enabled", async () => {
    const result = await evaluateAdmissionControls({
      region: {
        ...baseRegion,
        invitesPaused: true,
      } as any,
      path: "invite",
    });

    expect(result).toMatchObject({
      blocked: true,
      reason: "INVITES_PAUSED",
      fallbackMessage: "New invitations are paused right now.",
    });
  });

  it("blocks admits when the daily cap is reached", async () => {
    newMemberCountMock.mockResolvedValue(5);

    const result = await evaluateAdmissionControls({
      region: {
        ...baseRegion,
        newMemberDailyCap: 5,
        fallbackMessage: "Pilot admissions are paused while we clear the queue.",
      } as any,
      path: "admit",
    });

    expect(result).toMatchObject({
      blocked: true,
      reason: "NEW_MEMBER_CAP_REACHED",
      fallbackMessage: "Pilot admissions are paused while we clear the queue.",
      counts: {
        activeMembers: 0,
        newMembersToday: 5,
      },
    });
  });

  it("blocks admits when the active cohort cap is reached", async () => {
    activeMemberCountMock.mockResolvedValue(25);

    const result = await evaluateAdmissionControls({
      region: {
        ...baseRegion,
        activeMemberCap: 25,
      } as any,
      path: "admit",
    });

    expect(result).toMatchObject({
      blocked: true,
      reason: "ACTIVE_MEMBER_CAP_REACHED",
      fallbackMessage: "This pilot cohort is full right now.",
    });
  });

  it("classifies a tightly capped invite-only region as internal-only", () => {
    const summary = summarizePilotLaunchState(
      {
        ...baseRegion,
        mode: "INVITE_ONLY",
        activeMemberCap: 8,
      } as any,
      {
        activeMembers: 4,
        newMembersToday: 1,
      },
    );

    expect(summary.effectiveMode).toBe("internal_only");
    expect(summary.label).toBe("Internal only");
    expect(summary.admissionsOpen).toBe(true);
  });

  it("classifies a disabled region as pilot-paused", () => {
    const summary = summarizePilotLaunchState(
      {
        ...baseRegion,
        mode: "INVITE_ONLY",
        regionEnabled: false,
      } as any,
      {
        activeMembers: 30,
        newMembersToday: 3,
      },
    );

    expect(summary.effectiveMode).toBe("pilot_paused");
    expect(summary.admissionsOpen).toBe(false);
    expect(summary.reasons).toContain("Region is disabled, so new admissions are blocked.");
  });

  it("builds a waitlist-only preset without pausing existing support surfaces", () => {
    const preset = buildLaunchControlPreset(
      {
        ...baseRegion,
        mode: "INVITE_ONLY",
      } as any,
      "waitlist_only",
    );

    expect(preset).toMatchObject({
      effectiveMode: "waitlist_only",
      mode: "WAITLIST_ONLY",
      regionEnabled: true,
      admitsPaused: false,
      invitesPaused: false,
    });
    expect(preset.fallbackMessage).toContain("waitlist");
  });
});
