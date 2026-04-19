import { describe, expect, it } from "vitest";

import { buildMatchJourneyModel } from "./matchJourney";

describe("buildMatchJourneyModel", () => {
  it("treats an open chat without messages as conversation ready", () => {
    const model = buildMatchJourneyModel({
      partnerName: "Ari",
      matchId: "match-1",
      chat: {
        youConfirmed: true,
        themConfirmed: true,
        canChat: true,
        windowClosed: false,
      },
      thread: {
        status: "chat_open",
        introWindowClosed: false,
        unread: false,
        hasMessages: false,
      },
    });

    expect(model.primaryState).toBe("conversation_ready");
    expect(model.nextAction?.label).toBe("Send first message");
  });

  it("moves a reciprocal conversation into planning and flags membership blockers", () => {
    const model = buildMatchJourneyModel({
      partnerName: "Ari",
      matchId: "match-1",
      membership: {
        tier: "FREE_CORE",
        status: "inactive",
      },
      verification: {
        phoneVerified: true,
        selfieStatus: "approved",
      },
      chat: {
        youConfirmed: true,
        themConfirmed: true,
        canChat: true,
        windowClosed: false,
      },
      thread: {
        status: "chat_open",
        introWindowClosed: false,
        unread: false,
        hasMessages: true,
      },
      messages: [{ isYou: false }, { isYou: true }],
    });

    expect(model.primaryState).toBe("planning_next_step");
    expect(model.flags).toContain("membership_required");
    expect(model.nextAction?.href).toBe("/dashboard/payments");
  });

  it("uses thread-level chat_open state when full chat data is not loaded yet", () => {
    const model = buildMatchJourneyModel({
      partnerName: "Ari",
      matchId: "match-1",
      membership: {
        tier: "MEMBER",
        status: "active_paid",
      },
      verification: {
        phoneVerified: true,
        selfieStatus: "approved",
      },
      thread: {
        status: "chat_open",
        introWindowClosed: false,
        unread: false,
        hasMessages: true,
        planningEligible: true,
      },
    });

    expect(model.primaryState).toBe("planning_next_step");
    expect(model.nextAction?.label).toBe("Open Date Stakes");
  });

  it("flags verification when planning tools would still be blocked", () => {
    const model = buildMatchJourneyModel({
      partnerName: "Ari",
      matchId: "match-1",
      membership: {
        tier: "MEMBER",
        status: "active_paid",
      },
      verification: {
        phoneVerified: false,
        selfieStatus: "pending",
      },
      chat: {
        youConfirmed: false,
        themConfirmed: false,
        canChat: false,
        windowClosed: false,
      },
      thread: {
        status: "chat_pending",
        introWindowClosed: false,
        unread: false,
        hasMessages: false,
      },
    });

    expect(model.flags).toContain("verification_required");
  });

  it("prefers follow-up when the latest message is waiting on you", () => {
    const model = buildMatchJourneyModel({
      partnerName: "Ari",
      matchId: "match-1",
      chat: {
        youConfirmed: true,
        themConfirmed: true,
        canChat: true,
        windowClosed: false,
      },
      thread: {
        status: "chat_open",
        introWindowClosed: false,
        unread: true,
        hasMessages: true,
      },
      messages: [{ isYou: true }, { isYou: false }],
    });

    expect(model.primaryState).toBe("follow_up_needed");
    expect(model.nextAction?.label).toBe("Reply now");
  });

  it("surfaces active Date Stakes before generic planning guidance", () => {
    const model = buildMatchJourneyModel({
      partnerName: "Ari",
      matchId: "match-1",
      chat: {
        youConfirmed: true,
        themConfirmed: true,
        canChat: true,
        windowClosed: false,
      },
      thread: {
        status: "chat_open",
        introWindowClosed: false,
        unread: false,
        hasMessages: true,
      },
      messages: [{ isYou: true }, { isYou: false }],
      dateStake: {
        id: "stake-1",
        status: "authorized",
        amountCents: 500,
        currency: "USD",
        graceWindowHours: 4,
        ruleOutcome: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        authorizedAt: new Date().toISOString(),
        releasedAt: null,
        completedAt: null,
      },
    });

    expect(model.primaryState).toBe("stake_confirmed");
    expect(model.nextAction?.label).toBe("Review Date Stakes");
  });

  it("marks expired intros as closed", () => {
    const model = buildMatchJourneyModel({
      partnerName: "Ari",
      matchId: "match-1",
      thread: {
        status: "chat_pending",
        introWindowClosed: true,
        unread: false,
        hasMessages: false,
      },
    });

    expect(model.primaryState).toBe("conversation_closed");
    expect(model.nextAction?.href).toBe("/dashboard/matches");
  });
});
