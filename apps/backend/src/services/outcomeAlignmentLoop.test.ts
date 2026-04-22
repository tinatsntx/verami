import { describe, expect, it } from "vitest";

import {
  buildDashboardOutcomeAlignmentSummary,
  buildOutcomeAlignmentLoopSummary,
} from "./outcomeAlignmentLoop";

describe("outcomeAlignmentLoop", () => {
  it("returns null when no plan exists", () => {
    expect(
      buildOutcomeAlignmentLoopSummary({
        matchStatus: "CHAT_OPEN",
        hasPlan: false,
        planStatus: null,
        planStartsAt: null,
        planUpdatedAt: null,
        participantIds: ["member-a", "member-b"],
        outcomes: [],
      }),
    ).toBeNull();
  });

  it("marks both members as mutual second-date ready when both saved positive interest", () => {
    const planStartsAt = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
    const planUpdatedAt = new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString();

    const summary = buildOutcomeAlignmentLoopSummary({
      matchStatus: "CHAT_OPEN",
      hasPlan: true,
      planStatus: "CONFIRMED",
      planStartsAt,
      planUpdatedAt,
      participantIds: ["member-a", "member-b"],
      memberNames: {
        "member-a": "Avery",
        "member-b": "Jordan",
      },
      outcomes: [
        {
          userId: "member-a",
          viewedAt: new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString(),
          intent: "happened_and_interested",
          respondedAt: new Date(Date.now() - 5 * 60 * 60 * 1000 + 5 * 60 * 1000).toISOString(),
        },
        {
          userId: "member-b",
          viewedAt: new Date(Date.now() - 5 * 60 * 60 * 1000 + 2 * 60 * 1000).toISOString(),
          intent: "happened_and_interested",
          respondedAt: new Date(Date.now() - 5 * 60 * 60 * 1000 + 8 * 60 * 1000).toISOString(),
        },
      ],
    });

    expect(summary?.status).toBe("mutual_second_date_ready");
    expect(summary?.mutualSecondDateReady).toBe(true);
    expect(summary?.interestedMemberIds).toEqual(["member-a", "member-b"]);
  });

  it("keeps counterpart safety intent private from an interested viewer", () => {
    const planStartsAt = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
    const planUpdatedAt = new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString();

    const summary = buildDashboardOutcomeAlignmentSummary({
      matchStatus: "CHAT_OPEN",
      hasPlan: true,
      planStatus: "CONFIRMED",
      planStartsAt,
      planUpdatedAt,
      participantIds: ["member-a", "member-b"],
      viewerId: "member-a",
      outcomes: [
        {
          userId: "member-a",
          viewedAt: new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString(),
          intent: "happened_and_interested",
          respondedAt: new Date(Date.now() - 5 * 60 * 60 * 1000 + 5 * 60 * 1000).toISOString(),
        },
        {
          userId: "member-b",
          viewedAt: new Date(Date.now() - 5 * 60 * 60 * 1000 + 2 * 60 * 1000).toISOString(),
          intent: "felt_unsafe",
          respondedAt: new Date(Date.now() - 5 * 60 * 60 * 1000 + 8 * 60 * 1000).toISOString(),
        },
      ],
    });

    expect(summary?.status).toBe("one_sided_interest");
    expect(summary?.showSafetyReminder).toBe(false);
    expect(summary?.summary.toLowerCase()).not.toContain("unsafe");
    expect(summary?.summary.toLowerCase()).not.toContain("support-first");
  });

  it("keeps safety support visible when the viewer recorded an unsafe outcome", () => {
    const planStartsAt = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
    const planUpdatedAt = new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString();

    const summary = buildDashboardOutcomeAlignmentSummary({
      matchStatus: "CHAT_OPEN",
      hasPlan: true,
      planStatus: "CONFIRMED",
      planStartsAt,
      planUpdatedAt,
      participantIds: ["member-a", "member-b"],
      viewerId: "member-a",
      outcomes: [
        {
          userId: "member-a",
          viewedAt: new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString(),
          intent: "felt_unsafe",
          respondedAt: new Date(Date.now() - 5 * 60 * 60 * 1000 + 5 * 60 * 1000).toISOString(),
        },
      ],
    });

    expect(summary?.status).toBe("safety_follow_up");
    expect(summary?.showSafetyReminder).toBe(true);
    expect(summary?.recommendedAction).toContain("Pause the thread");
  });
});
