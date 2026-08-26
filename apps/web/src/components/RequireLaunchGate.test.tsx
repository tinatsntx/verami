import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { RequireLaunchGate } from "./RequireLaunchGate";

const mocks = vi.hoisted(() => ({
  checkLaunchStatus: vi.fn(),
  writeLaunchGateState: vi.fn(),
  authState: {
    session: { user: { id: "user-1", email: "member@example.com" } },
    loading: false,
  },
  apiState: {
    session: {
      intake: {
        payload: null as null | {
          location: {
            postalCode: string;
            city: string;
            state: string;
          };
        },
      },
    },
  },
  storedState: null as null | {
    mode: "IN_PILOT" | "OUT_OF_PILOT" | "UNKNOWN";
    allowed: boolean;
    checkedAt: number;
    userId?: string | null;
    verifiedState?: "TX";
  },
  fresh: false,
}));

vi.mock("../api/launch", () => ({
  checkLaunchStatus: mocks.checkLaunchStatus,
}));

vi.mock("../hooks/useAuthSession", () => ({
  useAuthSession: () => mocks.authState,
}));

vi.mock("../hooks/useSession", () => ({
  useSession: () => mocks.apiState,
}));

vi.mock("../lib/inviteStorage", () => ({
  readInviteToken: () => "invite-123456",
}));

vi.mock("../lib/launchGateStorage", () => ({
  readLaunchGateState: () => mocks.storedState,
  isLaunchGateFresh: () => mocks.fresh,
  writeLaunchGateState: (state: unknown) => {
    mocks.fresh = true;
    mocks.writeLaunchGateState(state);
  },
}));

describe("RequireLaunchGate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.fresh = false;
    mocks.apiState.session.intake.payload = {
      location: { postalCode: "78701", city: "Austin", state: "TX" },
    };
    mocks.storedState = {
      mode: "IN_PILOT",
      allowed: false,
      checkedAt: 0,
      userId: "user-1",
    };
  });

  it("uses the control-aware status decision for authenticated admission", async () => {
    mocks.checkLaunchStatus.mockResolvedValue({
      allowed: false,
      mode: "IN_PILOT",
      reason: "ADMITS_PAUSED",
      needsWaitlist: true,
      inviteAccepted: false,
      reasonCodes: ["ADMITS_PAUSED"],
      riskFlags: [],
    });

    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <RequireLaunchGate>
          <div>Member area</div>
        </RequireLaunchGate>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(mocks.checkLaunchStatus).toHaveBeenCalledWith({
        zip: "78701",
        city: "Austin",
        state: "TX",
        inviteCode: "invite-123456",
      });
    });
    await waitFor(() => {
      expect(mocks.writeLaunchGateState).toHaveBeenCalledWith(
        expect.objectContaining({
          allowed: false,
          userId: "user-1",
          reasonCodes: ["ADMITS_PAUSED"],
          inviteTokenPresent: true,
        }),
      );
    });
    expect(screen.queryByText("Member area")).not.toBeInTheDocument();
  });

  it("honors an accepted invite outside the pilot geography", async () => {
    mocks.checkLaunchStatus.mockResolvedValue({
      allowed: true,
      mode: "OUT_OF_PILOT",
      reason: "INVITE_ACCEPTED",
      needsWaitlist: false,
      inviteAccepted: true,
      reasonCodes: ["INVITE_ACCEPTED"],
      riskFlags: [],
    });

    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <RequireLaunchGate>
          <div>Member area</div>
        </RequireLaunchGate>
      </MemoryRouter>,
    );

    expect(await screen.findByText("Member area")).toBeInTheDocument();
    expect(mocks.writeLaunchGateState).toHaveBeenCalledWith(
      expect.objectContaining({
        allowed: true,
        mode: "OUT_OF_PILOT",
        inviteRequired: false,
      }),
    );
  });

  it("carries a Texas ZIP through the authenticated callback when intake is not loaded yet", async () => {
    mocks.apiState.session.intake.payload = null;
    mocks.checkLaunchStatus.mockResolvedValue({
      allowed: true,
      mode: "IN_PILOT",
      reason: "IN_PILOT",
      needsWaitlist: false,
      inviteAccepted: false,
      reasonCodes: ["TEXAS_STATEWIDE"],
      riskFlags: [],
    });

    render(
      <MemoryRouter initialEntries={["/intake/account?zip=78701"]}>
        <RequireLaunchGate>
          <div>Member area</div>
        </RequireLaunchGate>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(mocks.checkLaunchStatus).toHaveBeenCalledWith({
        zip: "78701",
        city: null,
        state: null,
        inviteCode: "invite-123456",
      });
    });
    expect(await screen.findByText("Member area")).toBeInTheDocument();
  });

  it("carries a server-issued Texas state signal through the first auth recheck", async () => {
    mocks.apiState.session.intake.payload = null;
    mocks.storedState = {
      mode: "IN_PILOT",
      allowed: true,
      checkedAt: Date.now(),
      userId: null,
      verifiedState: "TX",
    };
    mocks.fresh = true;
    mocks.checkLaunchStatus.mockResolvedValue({
      allowed: true,
      mode: "IN_PILOT",
      reason: "IN_PILOT",
      needsWaitlist: false,
      inviteAccepted: false,
      reasonCodes: ["STATE_IN_TEXAS"],
      riskFlags: [],
    });

    render(
      <MemoryRouter initialEntries={["/intake/account"]}>
        <RequireLaunchGate>
          <div>Member area</div>
        </RequireLaunchGate>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(mocks.checkLaunchStatus).toHaveBeenCalledWith({
        zip: null,
        city: null,
        state: "TX",
        inviteCode: "invite-123456",
      });
    });
    expect(await screen.findByText("Member area")).toBeInTheDocument();
  });
});
