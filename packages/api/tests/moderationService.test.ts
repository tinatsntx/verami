import { beforeEach, describe, expect, test, vi } from "vitest";
import { ModerationEventType } from "@prisma/client";
import { detectPiiMatches, processModerationEvent } from "../src/services/moderationService";
import { featureFlags } from "../src/featureFlags/sdk";
import { prisma } from "../src/lib/prisma";

describe("moderation service", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(featureFlags, "isEnabled").mockResolvedValue(true);
    vi.spyOn(prisma.moderationEvent, "create").mockResolvedValue({
      id: "mevt_1",
      userId: "user_guarded",
      type: "text",
      score: 0.5,
      action: "nudge",
      createdAt: new Date()
    } as any);
    vi.spyOn(prisma.riskScore, "findUnique").mockResolvedValue(null as any);
    vi.spyOn(prisma.riskScore, "upsert").mockResolvedValue({
      userId: "user_guarded",
      score: 0.4,
      updatedAt: new Date()
    } as any);
  });

  test("detects email and phone PII", () => {
    const matches = detectPiiMatches("Reach me at +1 (555) 111-2222 or guard@verami.app");
    expect(matches).toContain("email");
    expect(matches).toContain("phone");
  });

  test("returns nudge for toxic text", async () => {
    const decision = await processModerationEvent({
      userId: "user_guarded",
      reporterId: "user_guarded",
      type: ModerationEventType.text,
      text: "You are an idiot and a loser, what a stupid moron.",
      acknowledged: true
    });
    expect(decision.action).toBe("nudge");
    expect(decision.nudges.length).toBeGreaterThan(0);
  });

  test("restricts user when score exceeds threshold", async () => {
    vi.spyOn(prisma.riskScore, "findUnique").mockResolvedValue({
      userId: "user_guarded",
      score: 0.9,
      updatedAt: new Date()
    } as any);
    vi.spyOn(prisma.riskScore, "upsert").mockResolvedValue({
      userId: "user_guarded",
      score: 0.95,
      updatedAt: new Date()
    } as any);

    const decision = await processModerationEvent({
      userId: "user_guarded",
      reporterId: "mod",
      type: ModerationEventType.report,
      text: "Threatening message"
    });
    expect(decision.action).toBe("restrict");
    expect(decision.riskStatus).toBe("restricted");
  });
});
