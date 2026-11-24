import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LaunchGatePage } from "./LaunchGatePage";

const mocks = vi.hoisted(() => ({
  checkLaunchStatus: vi.fn(),
  fetchIntakeStatus: vi.fn(),
  readInviteToken: vi.fn(),
  writeInviteToken: vi.fn(),
  writeLaunchGateState: vi.fn(),
  authSession: null as { user: { id: string; email: string } } | null,
}));

vi.mock("../../api/launch", () => ({
  checkLaunchStatus: mocks.checkLaunchStatus,
}));

vi.mock("../../api/intakeStatus", () => ({
  fetchIntakeStatus: mocks.fetchIntakeStatus,
}));

vi.mock("../../hooks/useAuthSession", () => ({
  useAuthSession: () => ({
    session: mocks.authSession,
    loading: false,
  }),
}));

vi.mock("../../hooks/useSession", () => ({
  useSession: () => ({
    session: {
      intake: {
        payload: null,
      },
    },
  }),
}));

vi.mock("../../lib/inviteStorage", () => ({
  readInviteToken: mocks.readInviteToken,
  writeInviteToken: mocks.writeInviteToken,
}));

vi.mock("../../lib/launchGateStorage", () => ({
  writeLaunchGateState: mocks.writeLaunchGateState,
}));

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location-probe">{location.pathname}{location.search}</output>;
}

describe("LaunchGatePage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authSession = null;
    mocks.readInviteToken.mockReturnValue(null);
    mocks.checkLaunchStatus.mockResolvedValue({
      allowed: true,
      mode: "IN_PILOT",
      reason: "IN_PILOT",
      needsWaitlist: false,
      inviteAccepted: false,
      reasonCodes: ["GPS_IN_TEXAS"],
      riskFlags: [],
      recommendedNextStep: "CONTINUE",
      pilotRegionName: "Texas",
    });
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: (_success: PositionCallback, error: PositionErrorCallback) => {
          error({ code: 1, message: "permission denied" } as GeolocationPositionError);
        },
      },
    });
  });

  it("shows progress and prevents repeated Continue requests while finding the member's next step", async () => {
    mocks.authSession = { user: { id: 'member-1', email: 'member@example.com' } };
    let finish!: (value: { isComplete: boolean; nextStepPath: string }) => void;
    mocks.fetchIntakeStatus.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    render(<MemoryRouter initialEntries={["/launch-gate?state=TX"]}>
      <LaunchGatePage /><LocationProbe />
    </MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));
    const pending = screen.getByRole('button', { name: 'Opening your account…' });
    expect(pending).toBeDisabled();
    fireEvent.click(pending);
    expect(mocks.fetchIntakeStatus).toHaveBeenCalledTimes(1);
    finish({ isComplete: false, nextStepPath: '/intake/basics' });
    await waitFor(() => expect(screen.getByTestId('location-probe')).toHaveTextContent('/intake/basics?state=TX'));
  });

  it("consumes a coarse Texas state handoff and preserves it through login", async () => {
    render(
      <MemoryRouter initialEntries={["/launch-gate?state=TX"]}>
        <LaunchGatePage />
        <LocationProbe />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(mocks.checkLaunchStatus).toHaveBeenCalledWith({
        zip: null,
        city: null,
        state: "TX",
        inviteCode: null,
      });
    });
    expect(mocks.writeLaunchGateState).toHaveBeenCalledWith(
      expect.objectContaining({
        allowed: true,
        verifiedState: "TX",
      }),
    );

    expect(screen.queryByRole("link", { name: "Outside Texas? Join the nationwide waitlist." })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Log in to existing account" }));

    await waitFor(() => {
      expect(screen.getByTestId("location-probe")).toHaveTextContent(
        "/login?callbackUrl=%2Fdashboard%3Fstate%3DTX",
      );
    });
  });

  it("does not offer a waitlist CTA when Texas evidence is present but access needs re-checking", async () => {
    mocks.checkLaunchStatus.mockResolvedValue({
      allowed: false,
      mode: "IN_PILOT",
      reason: "ADMITS_PAUSED",
      needsWaitlist: true,
      inviteAccepted: false,
      reasonCodes: ["STATE_IN_TEXAS"],
      riskFlags: [],
      recommendedNextStep: "JOIN_WAITLIST",
      pilotRegionName: "Texas",
    });

    render(
      <MemoryRouter initialEntries={["/launch-gate?state=TX"]}>
        <LaunchGatePage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Let’s confirm your Texas access" })).toBeInTheDocument();
    });
    expect(screen.queryByRole("button", { name: /waitlist/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Outside Texas? Join the nationwide waitlist." })).toHaveAttribute(
      "href", "/waitlist?state=TX",
    );
  });

  it("does not offer a waitlist CTA for a transient launch-check error", async () => {
    mocks.checkLaunchStatus.mockRejectedValue(new Error("temporary network failure"));

    render(
      <MemoryRouter initialEntries={["/launch-gate"]}>
        <LaunchGatePage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "We couldn’t check your location." })).toBeInTheDocument();
    });
    expect(screen.queryByRole("button", { name: /waitlist/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Outside Texas? Join the nationwide waitlist." })).toHaveAttribute(
      "href", "/waitlist",
    );
  });

  it("offers the confirmed waitlist CTA only after the server confirms the location is outside Texas", async () => {
    mocks.checkLaunchStatus.mockResolvedValue({
      allowed: false,
      mode: "OUT_OF_PILOT",
      reason: "OUT_OF_PILOT",
      needsWaitlist: true,
      inviteAccepted: false,
      reasonCodes: ["GPS_OUT_OF_TEXAS"],
      riskFlags: [],
      recommendedNextStep: "JOIN_WAITLIST",
      pilotRegionName: "Texas",
    });

    render(
      <MemoryRouter initialEntries={["/launch-gate"]}>
        <LaunchGatePage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: /waitlist/i }).length).toBeGreaterThan(0);
    });
    expect(screen.getByRole("link", { name: "Outside Texas? Join the nationwide waitlist." })).toHaveAttribute(
      "href", "/waitlist",
    );
  });

  it.each(["denied", "unavailable"])("offers optional waitlist navigation when precise location is %s", async (permission) => {
    Object.defineProperty(navigator, "permissions", {
      configurable: true,
      value: permission === "unavailable" ? undefined : {
        query: vi.fn().mockResolvedValue({ state: permission }),
      },
    });
    if (permission === "unavailable") {
      Reflect.deleteProperty(navigator, "geolocation");
    }
    mocks.checkLaunchStatus.mockResolvedValue({
      allowed: false,
      mode: "UNKNOWN",
      reason: "GEO_REQUIRED",
      needsWaitlist: false,
      inviteAccepted: false,
      reasonCodes: ["NO_GEO_PERMISSION"],
      riskFlags: [],
      recommendedNextStep: "REQUEST_GEO",
    });

    render(
      <MemoryRouter initialEntries={["/launch-gate?zip=10001"]}>
        <LaunchGatePage />
        <LocationProbe />
      </MemoryRouter>,
    );

    const link = await screen.findByRole("link", { name: "Outside Texas? Join the nationwide waitlist." });
    expect(link).toHaveAttribute("href", "/waitlist?zip=10001");
    expect(link.closest("form, details")).toBeNull();
    expect(screen.getByText(/This does not mean you are out of area/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /waitlist/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("How Verami works"));
    expect(link).toBeVisible();

    const callsBeforeNavigation = mocks.checkLaunchStatus.mock.calls.length;
    fireEvent.click(link);
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/waitlist?zip=10001");
    expect(mocks.checkLaunchStatus).toHaveBeenCalledTimes(callsBeforeNavigation);
  });
});
