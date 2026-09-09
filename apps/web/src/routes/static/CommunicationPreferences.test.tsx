import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { PreferencesPage } from "./PreferencesPage";
import { UnsubscribePage } from "./UnsubscribePage";

describe("communication preference guidance", () => {
  it("provides support instead of a save button with no backend", () => {
    render(<MemoryRouter><PreferencesPage /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "Contact support" })).toHaveAttribute("href", "mailto:support@verami.app");
    expect(screen.queryByRole("button", { name: "Save preferences" })).not.toBeInTheDocument();
    expect(screen.getByText(/reply STOP/)).toBeInTheDocument();
  });
  it("does not claim a successful unsubscribe on a generic page visit", () => {
    render(<MemoryRouter><UnsubscribePage /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "Email subscription help" })).toBeInTheDocument();
    expect(screen.getByText(/can’t confirm your subscription status/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Resubscribe" })).not.toBeInTheDocument();
  });
});
