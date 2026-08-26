import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { WaitlistPage } from "./WaitlistPage";

vi.mock("./WaitlistForm", () => ({
  WaitlistForm: () => <div data-testid="waitlist-form">Waitlist form</div>,
}));

describe("WaitlistPage", () => {
  it.each([
    ["state", "/waitlist?state=TX"],
    ["ZIP", "/waitlist?zip=78701"],
  ])("does not render a waitlist CTA when the %s is Texas", (_label, path) => {
    render(
      <MemoryRouter initialEntries={[path]}>
        <WaitlistPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { name: "Texas access is open statewide." })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue to Texas access" })).toBeInTheDocument();
    expect(screen.queryByTestId("waitlist-form")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /waitlist/i })).not.toBeInTheDocument();
  });

  it("retains the waitlist form without Texas evidence", () => {
    render(
      <MemoryRouter initialEntries={["/waitlist"]}>
        <WaitlistPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { name: "Join the waitlist" })).toBeInTheDocument();
    expect(screen.getByTestId("waitlist-form")).toBeInTheDocument();
  });
});
