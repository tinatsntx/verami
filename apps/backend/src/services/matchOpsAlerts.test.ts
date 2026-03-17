import { describe, expect, it } from "vitest";

import { buildMatchOpsAlerts } from "./matchOpsAlerts";

describe("buildMatchOpsAlerts", () => {
  it("computes rates and healthy/watch/alert statuses", () => {
    const result = buildMatchOpsAlerts({
      windowDays: 28,
      verifiedActiveUsers: 40,
      chatsOpened: 20,
      matchesWithFirstMessage: 10,
      dateStakeAuthorizations: 8,
      successfulDates: 4,
      noShowOrFailedDates: 2,
      positiveFeedbackCount: 6,
      hardNoFeedbackCount: 1,
      successfulDatesPer100VerifiedActiveUsers: 10,
    });

    expect(result.derivedRates.chatOpenRatePer100VerifiedActiveUsers).toBe(50);
    expect(result.derivedRates.firstMessageRate).toBe(50);
    expect(result.derivedRates.successfulDateRate).toBe(50);
    expect(result.derivedRates.noShowRate).toBeCloseTo(33.33, 2);
    expect(result.alerts.find((item) => item.key === "chat_open_rate")?.status).toBe("healthy");
    expect(result.alerts.find((item) => item.key === "first_message_rate")?.status).toBe("watch");
    expect(result.alerts.find((item) => item.key === "no_show_rate")?.status).toBe("watch");
  });

  it("marks insufficient data when denominators are missing", () => {
    const result = buildMatchOpsAlerts({
      windowDays: 28,
      verifiedActiveUsers: 0,
      chatsOpened: 0,
      matchesWithFirstMessage: 0,
      dateStakeAuthorizations: 0,
      successfulDates: 0,
      noShowOrFailedDates: 0,
      positiveFeedbackCount: 0,
      hardNoFeedbackCount: 0,
      successfulDatesPer100VerifiedActiveUsers: null,
    });

    expect(result.alerts.every((item) => item.status === "insufficient_data")).toBe(true);
  });
});
