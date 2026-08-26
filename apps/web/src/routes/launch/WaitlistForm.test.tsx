import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { HttpError } from "../../api/http";
import { launchCopy } from "../../content/launchCopy";
import { WaitlistForm } from "./WaitlistForm";

const launchApiMocks = vi.hoisted(() => ({
  joinWaitlist: vi.fn(),
}));

vi.mock("../../api/launch", async () => {
  const actual = await vi.importActual<typeof import("../../api/launch")>("../../api/launch");
  return {
    ...actual,
    joinWaitlist: launchApiMocks.joinWaitlist,
  };
});

function renderWaitlistForm(props: Partial<ComponentProps<typeof WaitlistForm>> = {}) {
  render(
    <MemoryRouter>
      <WaitlistForm source="landing" {...props} />
      <LocationProbe />
    </MemoryRouter>,
  );
}

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location-probe">{location.pathname}{location.search}</output>;
}

function fillRequiredFields(zip = "10001") {
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: "person@example.com" },
  });
  fireEvent.change(screen.getByLabelText(/^ZIP code/), {
    target: { value: zip },
  });
  fireEvent.change(screen.getByLabelText(/^What are you looking for\?/), {
    target: { value: "intentional_dating" },
  });
  fireEvent.click(screen.getByRole("checkbox", { name: /Email me when Verami launches/i }));
}

describe("WaitlistForm", () => {
  beforeEach(() => {
    launchApiMocks.joinWaitlist.mockReset();
    launchApiMocks.joinWaitlist.mockResolvedValue({ ok: true });
  });

  it("submits stable intent and explicit consent", async () => {
    renderWaitlistForm();
    fillRequiredFields();

    fireEvent.click(screen.getByRole("button", { name: "Join the waitlist" }));

    await waitFor(() => {
      expect(launchApiMocks.joinWaitlist).toHaveBeenCalledWith({
        email: "person@example.com",
        zip: "10001",
        lat: null,
        lng: null,
        source: "landing",
        intent: "intentional_dating",
        emailConsent: true,
      });
    });
    expect(await screen.findByText(launchCopy.waitlist.success.title)).toBeInTheDocument();
  });

  it("forwards available coarse location metadata with a waitlist request", async () => {
    renderWaitlistForm({ accuracyMeters: 120, city: "Tulsa", state: "OK" });
    fillRequiredFields();

    fireEvent.click(screen.getByRole("button", { name: "Join the waitlist" }));

    await waitFor(() => {
      expect(launchApiMocks.joinWaitlist).toHaveBeenCalledWith(
        expect.objectContaining({
          accuracyMeters: 120,
          city: "Tulsa",
          state: "OK",
        }),
      );
    });
  });

  it("preserves the already-on-the-waitlist response for duplicate contacts", async () => {
    launchApiMocks.joinWaitlist.mockRejectedValue(
      new HttpError(
        new Response(
          JSON.stringify({
            error: {
              code: "DUPLICATE_WAITLIST_ENTRY",
              message: "Already on the waitlist",
            },
          }),
          { status: 409, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    renderWaitlistForm();
    fillRequiredFields();

    fireEvent.click(screen.getByRole("button", { name: "Join the waitlist" }));

    expect(await screen.findByText(launchCopy.waitlist.errors.duplicate)).toBeInTheDocument();
    expect(screen.queryByText(launchCopy.waitlist.success.title)).not.toBeInTheDocument();
  });

  it("does not enroll a Texas ZIP and routes back through the launch gate", async () => {
    renderWaitlistForm({ zip: "78701" });

    expect(screen.getByText("Texas access is open statewide.")).toBeInTheDocument();
    expect(launchApiMocks.joinWaitlist).not.toHaveBeenCalled();
    expect(screen.queryByText(launchCopy.waitlist.success.title)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Continue to Texas access" }));
    await waitFor(() => {
      expect(screen.getByTestId("location-probe")).toHaveTextContent(
        "/launch-gate?callbackUrl=%2Fintake%2Faccount&zip=78701",
      );
    });
  });

  it("does not render a waitlist form for a Texas state handoff", () => {
    renderWaitlistForm({ state: "TX" });

    expect(screen.getByText("Texas access is open statewide.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Join the waitlist" })).not.toBeInTheDocument();
    expect(launchApiMocks.joinWaitlist).not.toHaveBeenCalled();
  });

  it("honors a structured Texas-already-live response from the API", async () => {
    launchApiMocks.joinWaitlist.mockRejectedValue(
      new HttpError(
        new Response(
          JSON.stringify({
            error: {
              code: "TEXAS_ALREADY_LIVE",
              message: "Texas access is open",
            },
          }),
          { status: 409, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    renderWaitlistForm();
    fillRequiredFields("10001");

    fireEvent.click(screen.getByRole("button", { name: "Join the waitlist" }));

    await waitFor(() => {
      expect(screen.getByTestId("location-probe")).toHaveTextContent(
        "/launch-gate?callbackUrl=%2Fintake%2Faccount&zip=10001",
      );
    });
    expect(screen.queryByText(launchCopy.waitlist.success.title)).not.toBeInTheDocument();
  });

  it("does not show waitlist success when the server confirms Texas eligibility", async () => {
    launchApiMocks.joinWaitlist.mockResolvedValue({
      ok: true,
      allowed: true,
      reason: "TEXAS_ELIGIBLE",
      needsWaitlist: false,
      recommendedNextStep: "CONTINUE",
    });
    renderWaitlistForm();
    fillRequiredFields("10001");

    fireEvent.click(screen.getByRole("button", { name: "Join the waitlist" }));

    await waitFor(() => {
      expect(screen.getByTestId("location-probe")).toHaveTextContent(
        "/launch-gate?callbackUrl=%2Fintake%2Faccount&zip=10001",
      );
    });
    expect(screen.queryByText(launchCopy.waitlist.success.title)).not.toBeInTheDocument();
  });

  it("does not show waitlist success when a legacy server response carries a Texas mode", async () => {
    launchApiMocks.joinWaitlist.mockResolvedValue({
      ok: true,
      mode: "IN_PILOT",
      reasonCodes: ["GPS_IN_TEXAS"],
      recommendedNextStep: "CONTINUE",
    });
    renderWaitlistForm();
    fillRequiredFields("10001");

    fireEvent.click(screen.getByRole("button", { name: "Join the waitlist" }));

    await waitFor(() => {
      expect(screen.getByTestId("location-probe")).toHaveTextContent(
        "/launch-gate?callbackUrl=%2Fintake%2Faccount&zip=10001",
      );
    });
    expect(screen.queryByText(launchCopy.waitlist.success.title)).not.toBeInTheDocument();
  });
});
