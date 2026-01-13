import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";

import { MatchCard } from "../MatchCard";
import type { MatchCardProps } from "../MatchCard";

const baseItem: MatchCardProps["item"] = {
  id: "match-1",
  score: 88,
  reasons: [],
  conflicts: [],
  safeProfileSummary: {
    displayName: "Jamie",
    city: "Dallas",
  },
  chat: null,
};

describe("MatchCard trust ladder", () => {
  it("shows photo verified badge in profile and chat header", () => {
    render(
      <MatchCard
        viewerEmail="viewer@example.com"
        viewerVerificationLevel={2}
        item={{
          ...baseItem,
          safeProfileSummary: {
            ...baseItem.safeProfileSummary,
            photoVerified: true,
          },
        }}
      />,
    );

    expect(screen.getAllByText("Photo Verified")).toHaveLength(2);
  });

  it("blocks chat readiness when viewer lacks photo verification", () => {
    render(
      <MatchCard
        viewerEmail="viewer@example.com"
        viewerVerificationLevel={1}
        item={baseItem}
      />,
    );

    expect(screen.getByText("Complete photo verification to unlock chat.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Signal I am ready to chat" })).toBeDisabled();
  });
});
