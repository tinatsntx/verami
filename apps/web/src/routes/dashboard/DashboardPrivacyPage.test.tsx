import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DashboardPrivacyPage } from "./DashboardPrivacyPage";
import * as accountDeletionApi from "../../api/accountDeletion";
import * as dashboardApi from "../../api/dashboard";
import { HttpError } from "../../api/http";

const fetchAccountDeletionStateMock = vi.spyOn(accountDeletionApi, "fetchAccountDeletionState");
const fetchDataExportStatusMock = vi.spyOn(accountDeletionApi, "fetchDataExportStatus");
const fetchDashboardSummaryMock = vi.spyOn(dashboardApi, "fetchDashboardSummary");

describe("DashboardPrivacyPage", () => {
  beforeEach(() => {
    fetchAccountDeletionStateMock.mockReset();
    fetchDataExportStatusMock.mockReset();
    fetchDashboardSummaryMock.mockReset();

    fetchDashboardSummaryMock.mockResolvedValue({
      ok: true,
      user: { id: "user-1", name: "Test User", email: "test@example.com" },
      launchGate: { mode: "IN_PILOT", checkedAt: new Date().toISOString() },
      intake: { status: "submitted", lastUpdatedAt: null },
      nextBestActions: [],
      profileReadinessPercent: 82,
      relationshipProfile: {
        band: "GROWING",
        overallScore: 64,
        trustScore: 52,
        outcomeScore: 40,
        explicitSignals: {
          relationshipIntent: "long_term",
          valuesCount: 1,
          interestsCount: 1,
          dealbreakerCount: 0,
          politicsConsent: false,
        },
        verification: {
          phoneVerified: true,
          selfieApproved: true,
          faceCheckPassed: false,
        },
        chemistry: {
          status: "pending",
          hasInsights: false,
          tagCount: 0,
        },
        rcfa: {
          status: "NOT_STARTED",
          interpretability: null,
          dataQualityScore: null,
          highlights: [],
        },
        behavior: {
          activeDays30: 3,
          chatsOpened30: 1,
          messagesSent30: 2,
          successfulDates90: 0,
          noShowOrFailedDates90: 0,
          reportsAgainst90: 0,
          outcomeScore: 40,
        },
        summaryBullets: ["Privacy tools are always available."],
      },
      profile: {
        snapshotSummary: {
          relationshipIntent: "long_term",
          ageRange: { min: 30, max: 45 },
          distanceKm: 25,
          values: ["kindness"],
          interests: ["music"],
          dealbreakers: [],
          politicsConsent: false,
          politics: null,
        },
        photos: [],
        photoCount: 0,
        photoLimit: 3,
      },
      verification: {
        phoneVerified: true,
        phoneVerifiedAt: new Date().toISOString(),
        selfieStatus: "approved",
        selfieReviewReason: null,
      },
      membership: {
        status: "inactive",
        tier: "FREE_CORE",
        membershipSource: null,
        membershipActiveUntil: null,
        paypalSubscriptionId: null,
      },
      dateStakes: {
        pendingCount: 0,
        activeCount: 0,
      },
      counts: {
        unreadMessages: 0,
        newMatches: 0,
      },
      messages: {
        concierge: null,
        matches: [],
      },
      operatingMetrics: {
        personal: {
          userId: "user-1",
          activeDays30: 3,
          chatsOpened30: 1,
          messagesSent30: 2,
          successfulDates90: 0,
          noShowOrFailedDates90: 0,
          reportsAgainst90: 0,
          outcomeScore: 40,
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
    });
  });

  it("renders the manual fallback without unfinished-product copy when the API is unavailable", async () => {
    const notFound = new HttpError(new Response("", { status: 404 }));
    fetchAccountDeletionStateMock.mockRejectedValue(notFound);
    fetchDataExportStatusMock.mockRejectedValue(notFound);

    render(
      <MemoryRouter>
        <DashboardPrivacyPage />
      </MemoryRouter>,
    );

    expect(
      await screen.findByText("Privacy request API is unavailable in this environment"),
    ).toBeInTheDocument();
    expect(screen.getByText("Member journey")).toBeInTheDocument();
    expect(screen.getByText("What happens here")).toBeInTheDocument();
    expect(screen.queryByText("Privacy workflows are being finalized")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Request data export" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Request account deletion" })).toBeInTheDocument();
  });

  const baseDeletionState: accountDeletionApi.AccountDeletionState = {
    status: "pending",
    phase: "scheduled",
    requestId: "synthetic-request",
    force: false,
    executableAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    gracePeriodHours: 720,
    accountStatus: "active",
    holdActive: false,
    holdReason: null,
    billingStatus: "inactive",
    postponement: null,
  };

  function renderWithDeletionState(state: accountDeletionApi.AccountDeletionState) {
    fetchAccountDeletionStateMock.mockResolvedValue(state);
    fetchDataExportStatusMock.mockResolvedValue(null);
    render(
      <MemoryRouter>
        <DashboardPrivacyPage />
      </MemoryRouter>,
    );
  }

  const waitingCopy =
    "Your deletion is waiting for an open Date Stake to be settled. It will finish automatically once it is.";

  it("explains that a postponed deletion is waiting for an open Date Stake", async () => {
    renderWithDeletionState({
      ...baseDeletionState,
      postponement: { reason: "open_stake", nextCheckAt: baseDeletionState.executableAt! },
    });

    expect(await screen.findByText(waitingCopy)).toBeInTheDocument();
    expect(screen.queryByText(/We could not cancel your PayPal subscription/)).not.toBeInTheDocument();
    // The next re-check time moves daily; it is not an access end date.
    expect(screen.queryByText(/Access continues until/)).not.toBeInTheDocument();
  });

  it("does not show the waiting line without a postponement and keeps the access end date", async () => {
    renderWithDeletionState(baseDeletionState);

    expect(await screen.findByText(/Deletion requested and scheduled/)).toBeInTheDocument();
    expect(screen.queryByText(waitingCopy)).not.toBeInTheDocument();
    expect(screen.getByText(/Access continues until/)).toBeInTheDocument();
  });

  const subscriptionNoticeCopy =
    "Your PayPal subscription stays active until your account is deleted, and we cancel it then. To avoid another charge before that, cancel it now in PayPal.";
  const cancelFailedCopy =
    "We could not cancel your PayPal subscription yet, so your deletion is waiting. We will try again automatically. You can also cancel it yourself in PayPal.";

  function expectPaypalLinkNear(text: string) {
    const paragraph = screen.getByText((_, element) => element?.tagName === "P" && element.textContent?.startsWith(text) === true);
    const link = paragraph.querySelector("a");
    expect(link).not.toBeNull();
    expect(link).toHaveAttribute("href", "https://www.paypal.com/myaccount/autopay/");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noreferrer");
  }

  it("warns a member with a billable PayPal subscription that it is cancelled only at deletion", async () => {
    renderWithDeletionState({ ...baseDeletionState, subscriptionNotice: "paypal" });

    expect(await screen.findByText(/Deletion requested and scheduled/)).toBeInTheDocument();
    expectPaypalLinkNear(subscriptionNoticeCopy);
    expect(screen.getByText(/We schedule deletion for the later of 30 days/)).toBeInTheDocument();
  });

  it("does not show the PayPal notice without a billable subscription", async () => {
    renderWithDeletionState({ ...baseDeletionState, subscriptionNotice: null });

    expect(await screen.findByText(/Deletion requested and scheduled/)).toBeInTheDocument();
    expect(screen.queryByText(/Your PayPal subscription stays active/)).not.toBeInTheDocument();
  });

  it("explains that a deletion is waiting on a failed PayPal cancel", async () => {
    renderWithDeletionState({
      ...baseDeletionState,
      phase: "pending",
      postponement: { reason: "subscription_cancel_failed", nextCheckAt: baseDeletionState.executableAt! },
    });

    expect(await screen.findByText(/Deletion request is pending/)).toBeInTheDocument();
    expectPaypalLinkNear(cancelFailedCopy);
    expect(screen.queryByText(waitingCopy)).not.toBeInTheDocument();
    expect(screen.queryByText(/Access continues until/)).not.toBeInTheDocument();
  });

  it("asks the member to contact support when deletion is blocked, without claiming support was notified", async () => {
    renderWithDeletionState({ ...baseDeletionState, status: "blocked", phase: "blocked", blockedAt: new Date().toISOString() });

    expect(
      await screen.findByText("We could not complete your deletion. Please contact support so we can finish it."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/notified|will review/i)).not.toBeInTheDocument();
  });
});
