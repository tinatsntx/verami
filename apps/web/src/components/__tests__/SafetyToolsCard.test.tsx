import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SafetyToolsCard } from "../SafetyToolsCard";

describe("SafetyToolsCard", () => {
  it("renders a support-only state when report actions are not provided", () => {
    render(<SafetyToolsCard description="Safety support stays available before and after chat." />);

    expect(screen.getByText("Safety tools")).toBeInTheDocument();
    expect(
      screen.getByText(/Reporting and manual block support stay separate from compatibility/i),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Safety report reason")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Request block help" })).toBeInTheDocument();
  });

  it("renders report controls when handlers are provided", () => {
    render(
      <SafetyToolsCard
        description="Use the report tools if something feels off."
        reportReason="HARASSMENT"
        onReportReasonChange={vi.fn()}
        onReportProfile={vi.fn()}
        onReportLastMessage={vi.fn()}
        canReportLastMessage
      />,
    );

    expect(screen.getByLabelText("Safety report reason")).toHaveValue("HARASSMENT");
    expect(screen.getByRole("button", { name: "Report profile" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Report last message" })).toBeEnabled();
  });
});
