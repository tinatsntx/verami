import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { intakeSteps } from "../config/intakeSteps";
import { StepIndicator } from "./StepIndicator";

describe("StepIndicator", () => {
  it("keeps step navigation collapsed until requested and identifies the current step", () => {
    render(
      <MemoryRouter>
        <StepIndicator steps={intakeSteps} currentStep="rcfa" />
      </MemoryRouter>,
    );

    const summary = screen.getByText(/Viewing 8 of 9/);
    expect(summary.closest("details")).not.toHaveAttribute("open");
    fireEvent.click(summary);
    expect(screen.getByRole("link", { name: "Go to RCFA" })).toHaveAttribute("aria-current", "step");
    expect(screen.getByRole("link", { name: "Go to RCFA" })).toHaveAttribute("href", "/intake/rcfa");
    expect(screen.getByRole("link", { name: "Go to Account" })).toHaveAttribute("href", "/intake/account");
    expect(screen.getByRole("link", { name: "Go to Chemistry" })).toHaveAttribute("href", "/intake/chemistry");
  });
});
