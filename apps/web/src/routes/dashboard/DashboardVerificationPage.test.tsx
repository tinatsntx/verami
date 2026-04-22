import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DashboardVerificationPage } from "./DashboardVerificationPage";
import * as identityApi from "../../api/identity";
import * as dashboardApi from "../../api/dashboard";

const fetchIdentityStatusMock = vi.spyOn(identityApi, "fetchIdentityStatus");
const fetchDashboardSummaryMock = vi.spyOn(dashboardApi, "fetchDashboardSummary");

describe("DashboardVerificationPage", () => {
  beforeEach(() => {
    fetchIdentityStatusMock.mockReset();
    fetchDashboardSummaryMock.mockReset();

    fetchIdentityStatusMock.mockResolvedValue({
      phoneVerified: true,
      phoneVerifiedAt: new Date().toISOString(),
      selfieStatus: "none",
      selfieReviewReason: null,
      ageGate: {
        enabled: false,
        bucket: null,
        checkedAt: null,
        reasonCodes: [],
        retriesRemaining: 0,
        requiresIdAgeCheck: false,
        blocked: false,
      },
      idAgeCheck: {
        enabled: false,
        required: false,
        status: "not_required",
        ageVerified: null,
        faceMatch: null,
        checkedAt: null,
        reasonCodes: [],
        providerCheckId: null,
      },
      faceCheck: {
        enabled: true,
        mode: "required_for_matching",
        status: "not_started",
        lastReason: null,
        passedAt: null,
        duplicateRiskScore: null,
        latestAttemptId: null,
        nextAction: "start",
      },
    });

    fetchDashboardSummaryMock.mockResolvedValue({
      ok: true,
      user: { id: "u1", name: "Test User", email: "test@example.com" },
      launchGate: { mode: null, checkedAt: null },
      intake: { status: "submitted", lastUpdatedAt: null },
      nextBestActions: [
        {
          key: "complete_selfie",
          category: "verification",
          title: "Finish selfie verification",
          detail: "Selfie approval strengthens your trust score.",
          ctaLabel: "Finish verification",
          ctaPath: "/dashboard/verification",
          conciergeMode: "coach",
          conciergePrompt: "Help me finish selfie verification.",
          priority: 22,
        },
      ],
      profileReadinessPercent: 78,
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
          selfieApproved: false,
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
        summaryBullets: ["Verification and profile completion are the fastest ways to increase match quality."],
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
        selfieStatus: "none",
        selfieReviewReason: null,
      },
      chemistry: {
        enabled: true,
        status: "pending",
        updatedAt: null,
        photoCount: 0,
        maxPhotos: 12,
        consentAt: null,
        hasInsights: false,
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
          userId: "u1",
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

  it("renders live camera face-check controls when enabled", async () => {
    render(
      <MemoryRouter>
        <DashboardVerificationPage />
      </MemoryRouter>,
    );

    expect(
      await screen.findByText(
        /Phone verification is required\. Photo review or a live selfie check can be required/i,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Member journey")).toBeInTheDocument();
    expect(await screen.findByText("Verification checklist")).toBeInTheDocument();
    expect(await screen.findByText("Selfie verification (live camera)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Start live selfie check/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Privacy & support" })).toBeInTheDocument();
    expect(
      screen.getByText("Required before some matching or messaging features unlock."),
    ).toBeInTheDocument();
  });
});
