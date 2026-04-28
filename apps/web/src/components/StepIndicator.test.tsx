import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { intakeSteps } from "../config/intakeSteps";
import { StepIndicator } from "./StepIndicator";

describe("StepIndicator", () => {
  it("links directly to each intake section and marks prior steps complete", () => {
    render(
      <MemoryRouter>
        <StepIndicator steps={intakeSteps} currentStep="rcfa" />
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: "Go to RCFA" })).toHaveAttribute("href", "/intake/rcfa");
    expect(screen.getByRole("link", { name: "Go to Account" })).toHaveAttribute("href", "/intake/account");
    expect(screen.getByRole("link", { name: "Go to Account" }).querySelector(".bg-emerald-500")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to Review" }).querySelector(".bg-emerald-500")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to Chemistry" }).querySelector(".border-slate-300")).toBeTruthy();
  });
});
