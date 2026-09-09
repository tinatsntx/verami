import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { DashboardLayout } from "./DashboardLayout";

vi.mock("./DashboardConciergeWidget", () => ({ DashboardConciergeWidget: () => null }));

describe("mobile account navigation", () => {
  it("makes privacy, payments and verification reachable through More and closes it after navigation", () => {
    render(<MemoryRouter initialEntries={["/dashboard"]}><Routes><Route path="/dashboard" element={<DashboardLayout />}><Route path="privacy" element={<h1>Privacy tools</h1>} /></Route></Routes></MemoryRouter>);
    const mobile = within(screen.getByRole("navigation", { name: "Mobile navigation" }));
    const more = mobile.getByText("More");
    expect(more.closest("details")).not.toHaveAttribute("open");
    fireEvent.click(more);
    expect(mobile.getByRole("link", { name: "Payments" })).toHaveAttribute("href", "/dashboard/payments");
    expect(mobile.getByRole("link", { name: "Verification" })).toHaveAttribute("href", "/dashboard/verification");
    fireEvent.click(mobile.getByRole("link", { name: "Privacy" }));
    expect(screen.getByRole("heading", { name: "Privacy tools" })).toBeInTheDocument();
    expect(mobile.getByText("More").closest("details")).not.toHaveAttribute("open");
  });
});
