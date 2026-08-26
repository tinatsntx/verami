import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildLaunchControlPreset,
  evaluateAdmissionControls,
  summarizePilotLaunchState,
} from "./launchControls";
import { projectEffectiveRegionLaunchConfig } from "./launchConfig";
import { getPilotActiveMemberCount, getPilotNewMemberCountToday } from "./pilotHealth";

vi.mock("./pilotHealth", () => ({
  getPilotActiveMemberCount: vi.fn(),
  getPilotNewMemberCountToday: vi.fn(),
}));

const activeMemberCountMock = vi.mocked(getPilotActiveMemberCount);
const newMemberCountMock = vi.mocked(getPilotNewMemberCountToday);

const baseRegion = {
  regionKey: "other-region",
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

  it.each([
    ["WAITLIST_ONLY", { mode: "WAITLIST_ONLY" }],
    ["INVITE_ONLY", { mode: "INVITE_ONLY" }],
    ["disabled", { regionEnabled: false }],
    ["admissions paused", { admitsPaused: true }],
    ["invites paused", { invitesPaused: true }],
    ["daily cap reached", { newMemberDailyCap: 1 }],
    ["active cap reached", { activeMemberCap: 1 }],
  ])("never blocks Texas admission for %s", async (_label, overrides) => {
    activeMemberCountMock.mockResolvedValue(1);
    newMemberCountMock.mockResolvedValue(1);

    const result = await evaluateAdmissionControls({
      region: {
        ...baseRegion,
        regionKey: "texas",
        mode: "PUBLIC",
        regionEnabled: true,
        ...overrides,
      } as any,
      path: "admit",
    });

    expect(result).toMatchObject({
      blocked: false,
      reason: null,
      fallbackMessage: null,
    });
  });

  it("does not query KPI counts for Texas when storage is unavailable", async () => {
    activeMemberCountMock.mockRejectedValue(new Error("active KPI table unavailable"));
    newMemberCountMock.mockRejectedValue(new Error("daily KPI table unavailable"));

    const result = await evaluateAdmissionControls({
      region: {
        ...baseRegion,
        regionKey: "texas",
        mode: "WAITLIST_ONLY",
        regionEnabled: false,
        admitsPaused: true,
        invitesPaused: true,
        newMemberDailyCap: 1,
        activeMemberCap: 1,
      } as any,
      path: "admit",
    });

    expect(result).toEqual({
      blocked: false,
      reason: null,
      fallbackMessage: null,
      counts: {
        activeMembers: 0,
        newMembersToday: 0,
      },
    });
    expect(activeMemberCountMock).not.toHaveBeenCalled();
    expect(newMemberCountMock).not.toHaveBeenCalled();
  });

  it("projects every persisted Texas launch control to public statewide access", () => {
    const projected = projectEffectiveRegionLaunchConfig({
      ...baseRegion,
      regionKey: "dfw",
      mode: "WAITLIST_ONLY",
      regionEnabled: false,
      admitsPaused: true,
      invitesPaused: true,
      newMemberDailyCap: 1,
      activeMemberCap: 1,
      fallbackMessage: "Do not admit",
    } as any);

    expect(projected).toMatchObject({
      regionKey: "texas",
      name: "Texas",
      mode: "PUBLIC",
      regionEnabled: true,
      admitsPaused: false,
      invitesPaused: false,
      newMemberDailyCap: null,
      activeMemberCap: null,
      fallbackMessage: null,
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
