import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as dashboardApi from "../../api/dashboard";
import { DashboardOverviewPage } from "./DashboardOverviewPage";

describe("DashboardOverviewPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders account hub summary cards", async () => {
    vi.spyOn(dashboardApi, "fetchDashboardSummary").mockResolvedValue({
      ok: true,
      user: { id: "user-1", name: "Taylor", email: "taylor@example.com" },
      launchGate: { mode: "IN_PILOT", checkedAt: "2026-02-18T00:00:00.000Z" },
      intake: { status: "submitted", lastUpdatedAt: "2026-02-18T00:00:00.000Z" },
      profileReadinessPercent: 76,
      profile: {
        snapshotSummary: {
          relationshipIntent: "long_term",
          ageRange: { min: 28, max: 37 },
          distanceKm: 20,
          values: ["kindness"],
          interests: ["hiking"],
          dealbreakers: ["smoking"],
          politicsConsent: false,
          politics: null,
        },
        photos: [],
        photoCount: 0,
        photoLimit: 9,
      },
      verification: {
        phoneVerified: true,
        phoneVerifiedAt: "2026-02-18T00:00:00.000Z",
        selfieStatus: "approved",
        selfieReviewReason: null,
      },
      membership: {
        status: "active_paid",
        tier: "MEMBER",
        membershipSource: "PAYPAL",
        membershipActiveUntil: "2026-03-01T00:00:00.000Z",
        paypalSubscriptionId: "I-subscription",
      },
      dateStakes: { pendingCount: 1, activeCount: 2 },
      counts: { unreadMessages: 1, newMatches: 2 },
      messages: {
        concierge: {
          threadId: "thread-1",
          lastMessage: {
            role: "assistant",
            text: "Try a direct follow-up.",
            createdAt: "2026-02-18T00:00:00.000Z",
          },
        },
        matches: [
          {
            matchId: "match-1",
            partnerId: "user-2",
            partnerName: "Alex",
            status: "chat_open",
            createdAt: "2026-02-17T00:00:00.000Z",
            closesAt: "2026-02-21T00:00:00.000Z",
            introWindowClosed: false,
            unread: true,
            lastMessage: {
              id: "msg-1",
              text: "Want to meet this week?",
              createdAt: "2026-02-18T00:00:00.000Z",
            },
          },
        ],
      },
      matchDrop: {
        generatedAt: "2026-02-18T00:00:00.000Z",
        nextDropAt: "2026-02-19T00:00:00.000Z",
        tier: "MEMBER",
      },
    });

    render(
      <MemoryRouter>
        <DashboardOverviewPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Your Verami Hub")).toBeInTheDocument();
    expect(screen.getByText("Today's Focus")).toBeInTheDocument();
    expect(screen.getByText("Profile readiness")).toBeInTheDocument();
    expect(screen.getByText("Membership & Date Stakes")).toBeInTheDocument();
  });
});
