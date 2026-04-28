import { describe, expect, it } from "vitest";

import { buildDashboardNextBestActions } from "./dashboardOperator";

describe("buildDashboardNextBestActions", () => {
  it("prioritizes reply and RCFA actions when momentum is already present", () => {
    const actions = buildDashboardNextBestActions({
      intakeStatus: "submitted",
      profileReadinessPercent: 82,
      membershipTier: "MEMBER",
      profile: {
        displayName: "Casey",
        hasBio: true,
        photoCount: 4,
        photoLimit: 9,
      },
      snapshotSummary: {
        relationshipIntent: "long_term",
        ageRange: { min: 28, max: 37 },
        distanceKm: 25,
        values: ["kindness"],
        interests: ["music"],
        dealbreakers: [],
        politicsConsent: false,
        politics: null,
      },
      verification: {
        phoneVerified: true,
        selfieStatus: "approved",
        faceCheckStatus: "passed",
      },
      rcfa: {
        status: "NOT_STARTED",
        interpretability: null,
        dataQualityScore: null,
      },
      chemistry: {
        status: "pending",
        hasInsights: false,
      },
      counts: {
        unreadMessages: 1,
        newMatches: 0,
      },
      matches: [
        {
          matchId: "match-1",
          partnerId: "partner-1",
          partnerName: "Alex",
          status: "chat_open",
          introWindowClosed: false,
          unread: true,
          lastMessage: {
            id: "message-1",
            text: "Want to meet this week?",
            createdAt: new Date().toISOString(),
          },
        },
      ],
      dateStakes: {
        pendingCount: 0,
        activeCount: 0,
      },
      relationshipProfile: {
        band: "GROWING",
        overallScore: 72,
        trustScore: 66,
        outcomeScore: 58,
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
          faceCheckPassed: true,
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
          activeDays30: 4,
          chatsOpened30: 2,
          messagesSent30: 5,
          successfulDates90: 1,
          noShowOrFailedDates90: 0,
          reportsAgainst90: 0,
          outcomeScore: 58,
        },
        summaryBullets: ["Intent is set to long term."],
      },
    });

    expect(actions[0]?.key).toBe("reply_to_match");
    expect(actions.find((action) => action.key === "complete_rcfa")).toMatchObject({
      ctaLabel: "Start RCFA",
      ctaPath: "/intake/rcfa",
    });
    expect(actions.some((action) => action.key === "plan_first_date")).toBe(true);
  });

  it("does not ask members to complete RCFA after a completed RCFA result", () => {
    const actions = buildDashboardNextBestActions({
      intakeStatus: "submitted",
      profileReadinessPercent: 82,
      membershipTier: "FREE_CORE",
      profile: {
        displayName: "Casey",
        hasBio: true,
        photoCount: 3,
        photoLimit: 9,
      },
      snapshotSummary: {
        relationshipIntent: "long_term",
        ageRange: { min: 28, max: 37 },
        distanceKm: 25,
        values: ["kindness"],
        interests: ["music"],
        dealbreakers: [],
        politicsConsent: false,
        politics: null,
      },
      verification: {
        phoneVerified: true,
        selfieStatus: "none",
        faceCheckStatus: "off",
      },
      rcfa: {
        status: "COMPLETED",
        interpretability: "INTERPRETABLE",
        dataQualityScore: 85,
      },
      chemistry: {
        status: "off",
        hasInsights: false,
      },
      counts: {
        unreadMessages: 0,
        newMatches: 0,
      },
      matches: [],
      dateStakes: {
        pendingCount: 0,
        activeCount: 0,
      },
      relationshipProfile: {
        band: "GROWING",
        overallScore: 61,
        trustScore: 35,
        outcomeScore: 4,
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
          status: "off",
          hasInsights: false,
          tagCount: 0,
        },
        rcfa: {
          status: "COMPLETED",
          interpretability: "INTERPRETABLE",
          dataQualityScore: 85,
          highlights: [],
        },
        behavior: {
          activeDays30: 1,
          chatsOpened30: 0,
          messagesSent30: 0,
          successfulDates90: 0,
          noShowOrFailedDates90: 0,
          reportsAgainst90: 0,
          outcomeScore: 4,
        },
        summaryBullets: ["Intent is set to long term."],
      },
    });

    expect(actions.some((action) => action.key === "complete_rcfa")).toBe(false);
  });

  it("routes low-quality RCFA retakes back to the RCFA step", () => {
    const actions = buildDashboardNextBestActions({
      intakeStatus: "submitted",
      profileReadinessPercent: 82,
      membershipTier: "FREE_CORE",
      profile: {
        displayName: "Casey",
        hasBio: true,
        photoCount: 3,
        photoLimit: 9,
      },
      snapshotSummary: {
        relationshipIntent: "long_term",
        ageRange: { min: 28, max: 37 },
        distanceKm: 25,
        values: ["kindness"],
        interests: ["music"],
        dealbreakers: [],
        politicsConsent: false,
        politics: null,
      },
      verification: {
        phoneVerified: true,
        selfieStatus: "approved",
        faceCheckStatus: "passed",
      },
      rcfa: {
        status: "COMPLETED",
        interpretability: "NOT_INTERPRETABLE",
        dataQualityScore: 20,
      },
      chemistry: {
        status: "off",
        hasInsights: false,
      },
      counts: {
        unreadMessages: 0,
        newMatches: 0,
      },
      matches: [],
      dateStakes: {
        pendingCount: 0,
        activeCount: 0,
      },
      relationshipProfile: {
        band: "GROWING",
        overallScore: 61,
        trustScore: 80,
        outcomeScore: 4,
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
          faceCheckPassed: true,
        },
        chemistry: {
          status: "off",
          hasInsights: false,
          tagCount: 0,
        },
        rcfa: {
          status: "COMPLETED",
          interpretability: "NOT_INTERPRETABLE",
          dataQualityScore: 20,
          highlights: [],
        },
        behavior: {
          activeDays30: 1,
          chatsOpened30: 0,
          messagesSent30: 0,
          successfulDates90: 0,
          noShowOrFailedDates90: 0,
          reportsAgainst90: 0,
          outcomeScore: 4,
        },
        summaryBullets: ["Intent is set to long term."],
      },
    });

    expect(actions.find((action) => action.key === "complete_rcfa")).toMatchObject({
      ctaLabel: "Retake RCFA",
      ctaPath: "/intake/rcfa",
    });
  });

  it("falls back to trust and profile actions for low-signal users", () => {
    const actions = buildDashboardNextBestActions({
      intakeStatus: "not_started",
      profileReadinessPercent: 18,
      membershipTier: "FREE_CORE",
      profile: {
        displayName: null,
        hasBio: false,
        photoCount: 0,
        photoLimit: 3,
      },
      snapshotSummary: {
        relationshipIntent: null,
        ageRange: null,
        distanceKm: null,
        values: [],
        interests: [],
        dealbreakers: [],
        politicsConsent: false,
        politics: null,
      },
      verification: {
        phoneVerified: false,
        selfieStatus: "none",
        faceCheckStatus: "not_started",
      },
      rcfa: {
        status: "NOT_STARTED",
        interpretability: null,
        dataQualityScore: null,
      },
      chemistry: {
        status: "off",
        hasInsights: false,
      },
      counts: {
        unreadMessages: 0,
        newMatches: 0,
      },
      matches: [],
      dateStakes: {
        pendingCount: 0,
        activeCount: 0,
      },
      relationshipProfile: {
        band: "FOUNDATION",
        overallScore: 22,
        trustScore: 10,
        outcomeScore: 0,
        explicitSignals: {
          relationshipIntent: null,
          valuesCount: 0,
          interestsCount: 0,
          dealbreakerCount: 0,
          politicsConsent: false,
        },
        verification: {
          phoneVerified: false,
          selfieApproved: false,
          faceCheckPassed: false,
        },
        chemistry: {
          status: "off",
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
          activeDays30: 0,
          chatsOpened30: 0,
          messagesSent30: 0,
          successfulDates90: 0,
          noShowOrFailedDates90: 0,
          reportsAgainst90: 0,
          outcomeScore: 0,
        },
        summaryBullets: ["Verification and profile completion are the fastest ways to increase match quality."],
      },
    });

    expect(actions.map((action) => action.key)).toEqual([
      "verify_phone",
      "complete_selfie",
      "finish_face_check",
      "complete_rcfa",
      "finish_intake",
    ]);
  });
});
