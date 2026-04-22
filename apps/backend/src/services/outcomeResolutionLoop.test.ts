import { describe, expect, it } from "vitest";

import {
  buildOutcomeResolutionLoopSummary,
  serializeOutcomeResolutionState,
} from "./outcomeResolutionLoop";

describe("outcomeResolutionLoop", () => {
  it("marks a past plan without a view as awaiting outcome review", () => {
    const planStartsAt = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
    const planUpdatedAt = new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString();
    const state = serializeOutcomeResolutionState({
      matchStatus: "CHAT_OPEN",
      hasPlan: true,
      planStatus: "CONFIRMED",
      planStartsAt,
      planUpdatedAt,
      outcome: null,
    });

    expect(state).toEqual({
      status: "awaiting_my_outcome_resolution",
      viewedAt: null,
      intent: null,
      respondedAt: null,
      needsResponse: true,
      needsRecovery: false,
      needsSafetyFollowUp: false,
    });
  });

  it("lets a viewed past plan move into ready-to-answer state", () => {
    const planStartsAt = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
    const planUpdatedAt = new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString();
    const state = serializeOutcomeResolutionState({
      matchStatus: "CHAT_OPEN",
      hasPlan: true,
      planStatus: "CONFIRMED",
      planStartsAt,
      planUpdatedAt,
      outcome: {
        userId: "member-a",
        viewedAt: new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString(),
        intent: null,
        respondedAt: null,
      },
    });

    expect(state?.status).toBe("outcome_resolution_ready");
    expect(state?.needsResponse).toBe(true);
  });

  it("captures explicit second-date interest without claiming mutual interest", () => {
    const planStartsAt = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
    const planUpdatedAt = new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString();
    const state = serializeOutcomeResolutionState({
      matchStatus: "CHAT_OPEN",
      hasPlan: true,
      planStatus: "CONFIRMED",
      planStartsAt,
      planUpdatedAt,
      outcome: {
        userId: "member-a",
        viewedAt: new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString(),
        intent: "happened_and_interested",
        respondedAt: new Date(Date.now() - 5 * 60 * 60 * 1000 + 5 * 60 * 1000).toISOString(),
      },
    });

    expect(state?.status).toBe("interested_in_second_date");
    expect(state?.needsRecovery).toBe(false);
  });

  it("summarizes mixed post-date outcomes without inventing agreement", () => {
    const planStartsAt = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
    const planUpdatedAt = new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString();
    const summary = buildOutcomeResolutionLoopSummary({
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
          viewedAt: new Date(Date.now() - 5 * 60 * 60 * 1000 + 3 * 60 * 1000).toISOString(),
          intent: "happened_not_sure",
          respondedAt: new Date(Date.now() - 5 * 60 * 60 * 1000 + 8 * 60 * 1000).toISOString(),
        },
      ],
    });

    expect(summary?.status).toBe("plan_happened");
    expect(summary?.interestedMemberIds).toEqual(["member-a"]);
    expect(summary?.notSureMemberIds).toEqual(["member-b"]);
    expect(summary?.allResponded).toBe(true);
  });

  it("prioritizes safety follow-up when a member records an unsafe outcome", () => {
    const planStartsAt = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
    const planUpdatedAt = new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString();
    const summary = buildOutcomeResolutionLoopSummary({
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
          intent: "felt_unsafe",
          respondedAt: new Date(Date.now() - 5 * 60 * 60 * 1000 + 5 * 60 * 1000).toISOString(),
        },
      ],
    });

    expect(summary?.status).toBe("safety_follow_up");
    expect(summary?.unsafeMemberIds).toEqual(["member-a"]);
    expect(summary?.needsSafetyFollowUp).toBe(true);
  });
});
