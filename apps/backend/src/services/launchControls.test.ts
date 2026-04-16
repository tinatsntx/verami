import { beforeEach, describe, expect, it, vi } from "vitest";

import { evaluateAdmissionControls } from "./launchControls";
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
});
