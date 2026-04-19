import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as dashboardApi from "../../api/dashboard";
import { DashboardMatchesPage } from "./DashboardMatchesPage";

vi.mock("../results/ResultsPage", () => ({
  ResultsPage: () => <div data-testid="results-page" />,
}));

const fetchDashboardSummaryMock = vi.spyOn(dashboardApi, "fetchDashboardSummary");
const fetchDashboardMatchProfileMock = vi.spyOn(dashboardApi, "fetchDashboardMatchProfile");
const fetchGodModeStatusMock = vi.spyOn(dashboardApi, "fetchGodModeStatus");

function buildSummary(): dashboardApi.DashboardSummary {
  const now = new Date().toISOString();
  return {
    ok: true,
    user: { id: "user-1", name: "Casey", email: "casey@example.com" },
    launchGate: { mode: "IN_PILOT", checkedAt: now },
    intake: { status: "submitted", lastUpdatedAt: now },
    nextBestActions: [],
    profileReadinessPercent: 90,
    relationshipProfile: {
      band: "HIGH_SIGNAL",
      overallScore: 82,
      trustScore: 84,
      outcomeScore: 70,
      explicitSignals: {
        relationshipIntent: "long_term",
        valuesCount: 2,
        interestsCount: 2,
        dealbreakerCount: 1,
        politicsConsent: false,
      },
      verification: {
        phoneVerified: true,
        selfieApproved: true,
        faceCheckPassed: true,
      },
      chemistry: {
        status: "ready",
        hasInsights: true,
        tagCount: 3,
      },
      rcfa: {
        status: "COMPLETE",
        interpretability: "INTERPRETABLE",
        dataQualityScore: 88,
        highlights: ["Consistent answers"],
      },
      behavior: {
        activeDays30: 10,
        chatsOpened30: 4,
        messagesSent30: 12,
        successfulDates90: 1,
        noShowOrFailedDates90: 0,
        reportsAgainst90: 0,
        outcomeScore: 70,
      },
      summaryBullets: ["Strong trust and profile signal."],
    },
    profile: {
      snapshotSummary: {
        relationshipIntent: "long_term",
        ageRange: { min: 30, max: 42 },
        distanceKm: 25,
        values: ["kindness", "humor"],
        interests: ["music", "coffee"],
        dealbreakers: ["smoking"],
        politicsConsent: false,
        politics: null,
      },
      photos: [],
      photoCount: 2,
      photoLimit: 9,
    },
    verification: {
      phoneVerified: true,
      phoneVerifiedAt: now,
      selfieStatus: "approved",
      selfieReviewReason: null,
    },
    membership: {
      status: "active_paid",
      tier: "MEMBER",
      membershipSource: "PAYPAL",
      membershipActiveUntil: null,
      paypalSubscriptionId: "sub_123",
    },
    dateStakes: {
      pendingCount: 0,
      activeCount: 0,
    },
    counts: {
      unreadMessages: 0,
      newMatches: 1,
    },
    messages: {
      concierge: null,
      matches: [
        {
          matchId: "match-1",
          partnerId: "partner-1",
          partnerName: "Ari",
          status: "chat_open",
          createdAt: now,
          closesAt: null,
          introWindowClosed: false,
          unread: false,
          lastMessage: {
            id: "message-1",
            text: "I’m free Thursday after work if that fits.",
            createdAt: now,
          },
        },
      ],
    },
    operatingMetrics: {
      personal: {
        userId: "user-1",
        activeDays30: 10,
        chatsOpened30: 4,
        messagesSent30: 12,
        successfulDates90: 1,
        noShowOrFailedDates90: 0,
        reportsAgainst90: 0,
        outcomeScore: 70,
      },
      system: {
        windowDays: 28,
        verifiedActiveUsers: 10,
        chatsOpened: 7,
        matchesWithFirstMessage: 6,
        successfulDates: 2,
        positiveFeedbackCount: 1,
        hardNoFeedbackCount: 1,
        successfulDatesPer100VerifiedActiveUsers: 20,
      },
    },
    matchDrop: null,
  };
}

function buildMatchProfile(): dashboardApi.DashboardMatchProfile {
  return {
    matchId: "match-1",
    partnerId: "partner-1",
    status: "chat_open",
    displayName: "Ari",
    age: 33,
    city: "Dallas",
    state: "TX",
    bio: "Direct, playful, and ready to meet in person.",
    photos: [],
    dateStake: null,
    snapshotSummary: {
      relationshipIntent: "long_term",
      ageRange: { min: 30, max: 42 },
      distanceKm: 20,
      values: ["kindness", "humor"],
      interests: ["coffee", "music"],
      dealbreakers: ["smoking"],
      politicsConsent: false,
      politics: null,
    },
  };
}

describe("DashboardMatchesPage", () => {
  beforeEach(() => {
    fetchDashboardSummaryMock.mockReset();
    fetchDashboardMatchProfileMock.mockReset();
    fetchGodModeStatusMock.mockReset();

    fetchDashboardSummaryMock.mockResolvedValue(buildSummary());
    fetchDashboardMatchProfileMock.mockResolvedValue(buildMatchProfile());
    fetchGodModeStatusMock.mockResolvedValue({ ok: true, enabled: false, tier: null });
  });

  it("shows match state, stake availability, and the next action in context", async () => {
    render(
      <MemoryRouter initialEntries={["/dashboard/matches?matchId=match-1"]}>
        <DashboardMatchesPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Matches")).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: /Planning \(1\)/ }));
    await waitFor(() => {
      expect(screen.getAllByText("Date Stakes available").length).toBeGreaterThan(0);
      expect(screen.getByRole("link", { name: "Plan with concierge" })).toHaveAttribute(
        "href",
        "/dashboard/messages?tab=matches&matchId=match-1",
      );
      const stakeLinks = screen.getAllByRole("link", { name: "Open Date Stakes" });
      expect(stakeLinks.some((link) => link.getAttribute("href") === "/dashboard/stakes?matchId=match-1")).toBe(
        true,
      );
    });
    expect(screen.queryByRole("button", { name: /Mark planning/i })).not.toBeInTheDocument();
  });
});
