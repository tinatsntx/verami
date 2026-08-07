import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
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

function renderWaitlistForm() {
  render(
    <MemoryRouter>
      <WaitlistForm source="landing" />
    </MemoryRouter>,
  );
}

function fillRequiredFields() {
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: "person@example.com" },
  });
  fireEvent.change(screen.getByLabelText(/^ZIP code/), {
    target: { value: "75201" },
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
        zip: "75201",
        lat: null,
        lng: null,
        source: "landing",
        intent: "intentional_dating",
        emailConsent: true,
      });
    });
    expect(await screen.findByText(launchCopy.waitlist.success.title)).toBeInTheDocument();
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
});
