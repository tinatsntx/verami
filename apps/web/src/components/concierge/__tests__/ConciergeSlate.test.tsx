import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { ConciergeSlate } from "../ConciergeSlate";
import type { ConciergeProfilerSlateCard } from "../../../api/conciergeProfiler";

describe("ConciergeSlate", () => {
  const baseCard: ConciergeProfilerSlateCard = {
    id: "c1",
    displayName: "Alex",
    summary: "Weekend hikes and coffee chats",
    photoUrl: undefined,
    age: 32,
    distanceMiles: 12
  };

  it("shows miles-first distance and explains insight", () => {
    render(
      <ConciergeSlate
        cards={[baseCard]}
        insight="Matches your distance comfort zone"
      />
    );

    expect(screen.getByText(/Alex/)).toBeInTheDocument();
    expect(screen.getByText(/12 mi \(19 km\)/)).toBeInTheDocument();
    expect(screen.queryByText(/score|reciprocal/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Why this matters/i)).toHaveTextContent(
      "Why this matters: Matches your distance comfort zone"
    );
  });
});

