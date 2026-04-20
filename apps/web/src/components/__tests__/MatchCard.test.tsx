import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import { beforeAll, vi } from "vitest";

import { MatchCard } from "../MatchCard";
import type { MatchCardProps } from "../MatchCard";
import * as reportsApi from "../../api/reports";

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
  beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: vi.fn(),
    });
  });

  it("shows photo verified badge in profile and chat header", () => {
    render(
      <MemoryRouter>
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
        />
      </MemoryRouter>,
    );

    expect(screen.getAllByText("Photo Verified")).toHaveLength(2);
  });

  it("blocks chat readiness when viewer lacks photo verification", () => {
    render(
      <MemoryRouter>
        <MatchCard
          viewerEmail="viewer@example.com"
          viewerVerificationLevel={1}
          item={baseItem}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("Complete photo verification to unlock chat.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Signal I am ready to chat" })).toBeDisabled();
  });

  it("shows safety tools before chat opens", () => {
    render(
      <MemoryRouter>
        <MatchCard
          viewerEmail="viewer@example.com"
          viewerVerificationLevel={2}
          item={baseItem}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("Safety tools")).toBeInTheDocument();
    expect(screen.getByText("Review the fit, then decide whether to open chat")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Report profile" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Request block help" })).toHaveAttribute(
      "href",
      "mailto:support@verami.app?subject=Manual%20block%20request",
    );
  });

  it("shows a ready-to-chat next step when both people can message", () => {
    render(
      <MemoryRouter>
        <MatchCard
          viewerEmail="viewer@example.com"
          viewerVerificationLevel={2}
          item={{
            ...baseItem,
            chat: {
              matchId: "chat-1",
              youConfirmed: true,
              themConfirmed: true,
              canChat: true,
              chatOpenedAt: new Date().toISOString(),
              closesAt: null,
              windowClosed: false,
              lastMessage: null,
            },
          }}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("Chat just opened")).toBeInTheDocument();
    expect(screen.getByText("Conversation just opened")).toBeInTheDocument();
    expect(screen.getByText("Start with one easy exchange first")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Send first message" })).toHaveAttribute(
      "href",
      "/dashboard/messages?tab=matches&matchId=chat-1",
    );
  });

  it("shows bounded chemistry assist copy instead of shared-tag overlap", async () => {
    await userEvent.click(
      render(
        <MemoryRouter>
          <MatchCard
            viewerEmail="viewer@example.com"
            viewerVerificationLevel={2}
            item={{
              ...baseItem,
              whyYoureSeeingThis: ["Aligned preferences and profile signals."],
              chemistryRerank: {
                eligible: true,
                applied: true,
                state: "applied",
                reason: "applied",
                confidenceBucket: "high",
                boostBand: "small",
              },
            }}
          />
        </MemoryRouter>,
      ).getByRole("button", { name: /Why this match/i }),
    );

    expect(screen.getByText("Chemistry assist active")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Optional chemistry settings slightly adjusted this curated order without replacing your main match signals.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("Chemistry overlap")).not.toBeInTheDocument();
  });

  it("shows the moderation reference after a report is submitted", async () => {
    const submitReportMock = vi
      .spyOn(reportsApi, "submitReport")
      .mockResolvedValue({ ok: true, reportId: "report-1", caseId: "case-1", reference: "RPT-ABC12345" });

    render(
      <MemoryRouter>
        <MatchCard
          viewerEmail="viewer@example.com"
          viewerVerificationLevel={2}
          item={{
            ...baseItem,
            chat: {
              matchId: "chat-1",
              youConfirmed: true,
              themConfirmed: true,
              canChat: true,
              chatOpenedAt: new Date().toISOString(),
              closesAt: null,
              windowClosed: false,
              lastMessage: {
                body: "Hi there",
                senderId: "match-user",
                createdAt: new Date().toISOString(),
              },
            },
          }}
        />
      </MemoryRouter>,
    );

    await userEvent.click(screen.getByRole("button", { name: "Report profile" }));

    expect(await screen.findByText("Report received. Reference: RPT-ABC12345.")).toBeInTheDocument();
    expect(submitReportMock).toHaveBeenCalledWith({
      targetType: "profile",
      targetId: "match-1",
      reason: "JOB_SOLICITATION",
    });
  });
});
