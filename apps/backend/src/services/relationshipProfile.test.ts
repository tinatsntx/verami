import { describe, expect, it } from "vitest";

import {
  buildRelationshipProfileSummary,
  computeRelationshipOutcomeScore,
  computeRelationshipProfileBoost,
} from "./relationshipProfile";

describe("relationshipProfile", () => {
  it("builds a high-signal summary for strong profiles", () => {
    const summary = buildRelationshipProfileSummary({
      profileReadinessPercent: 92,
      intakeStatus: "submitted",
      membershipTier: "MEMBER",
      snapshotSummary: {
        relationshipIntent: "long_term",
        ageRange: { min: 28, max: 38 },
        distanceKm: 25,
        values: ["kindness", "growth", "consistency"],
        interests: ["music", "travel"],
        dealbreakers: ["smoking"],
        politicsConsent: false,
        politics: null,
      },
      verification: {
        phoneVerified: true,
        selfieStatus: "approved",
        faceCheckStatus: "passed",
      },
      chemistry: {
        status: "ready",
        hasInsights: true,
        tagCount: 4,
      },
      rcfa: {
        status: "COMPLETED",
        interpretability: "INTERPRETABLE",
        dataQualityScore: 94,
        highlights: ["conflict repair: tends to repair quickly after stress"],
      },
      behavior: {
        activeDays30: 12,
        chatsOpened30: 4,
        messagesSent30: 16,
        successfulDates90: 2,
        noShowOrFailedDates90: 0,
        reportsAgainst90: 0,
      },
    });

    expect(summary.band).toBe("HIGH_SIGNAL");
    expect(summary.overallScore).toBeGreaterThanOrEqual(80);
    expect(summary.trustScore).toBeGreaterThanOrEqual(90);
    expect(summary.outcomeScore).toBeGreaterThanOrEqual(80);
    expect(summary.summaryBullets.length).toBeGreaterThan(1);
    expect(summary.summaryBullets.join(" ")).not.toContain("RCFA is still incomplete");
  });

  it("reduces outcome score when reports and failed dates stack up", () => {
    expect(
      computeRelationshipOutcomeScore({
        activeDays30: 4,
        chatsOpened30: 1,
        messagesSent30: 3,
        successfulDates90: 0,
        noShowOrFailedDates90: 2,
        reportsAgainst90: 1,
      }),
    ).toBeLessThan(35);
  });

  it("only boosts ranking once the profile clears the low-signal threshold", () => {
    expect(computeRelationshipProfileBoost(35, 6)).toBe(0);
    expect(computeRelationshipProfileBoost(85, 6)).toBeGreaterThan(4);
  });
});
