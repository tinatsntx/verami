import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LaunchGuardPage } from "./LaunchGuardPage";
import { launchCopy } from "../../content/launchCopy";

const mocks = vi.hoisted(() => ({
  readLaunchGateState: vi.fn(),
}));

vi.mock("../../lib/launchGateStorage", () => ({
  readLaunchGateState: mocks.readLaunchGateState,
}));

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location-probe">{location.pathname}{location.search}</output>;
}

describe("LaunchGuardPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.readLaunchGateState.mockReturnValue(null);
  });

  it("does not offer a waitlist CTA for a Texas state handoff", () => {
    render(
      <MemoryRouter initialEntries={["/not-live-here-yet?state=TX"]}>
        <LaunchGuardPage />
      </MemoryRouter>,
    );

    expect(screen.getByText(launchCopy.guard.body)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /waitlist/i })).not.toBeInTheDocument();
  });

  it("keeps transient or missing launch state off the waitlist path", () => {
    render(
      <MemoryRouter initialEntries={["/not-live-here-yet"]}>
        <LaunchGuardPage />
      </MemoryRouter>,
    );

    expect(screen.getByText(launchCopy.guard.body)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /waitlist/i })).not.toBeInTheDocument();
  });

  it("retains the waitlist CTA for a server-confirmed outside-Texas decision", () => {
    mocks.readLaunchGateState.mockReturnValue({
      mode: "OUT_OF_PILOT",
      allowed: false,
      checkedAt: Date.now(),
      reasonCodes: ["GPS_OUT_OF_TEXAS"],
    });

    render(
      <MemoryRouter initialEntries={["/not-live-here-yet"]}>
        <LaunchGuardPage />
        <LocationProbe />
      </MemoryRouter>,
    );

    const waitlistButton = screen.getByRole("button", { name: launchCopy.guard.secondaryCta });
    expect(waitlistButton).toBeInTheDocument();
    fireEvent.click(waitlistButton);
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/waitlist");
  });
});
