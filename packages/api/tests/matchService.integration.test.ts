import { describe, expect, test, beforeEach, vi } from "vitest";
import { extendMatch, expireDueMatches } from "../src/services/matchService";
import { prisma } from "../src/lib/prisma";
import * as proxyService from "../src/services/proxyService";

const matchBase = {
  id: "match_1",
  userAId: "user_a",
  userBId: "user_b",
  createdAt: new Date("2025-01-01T00:00:00Z"),
  expiresAt: new Date("2025-01-02T00:00:00Z"),
  extendedById: null,
  policy: "either_first",
  status: "pending",
  startedViaPromptId: null,
  conversation: null
};

describe("match service integration", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(proxyService, "closeProxySessionsForMatch").mockResolvedValue();
  });

  test("allows a single extension", async () => {
    const findUnique = vi
      .spyOn(prisma.match, "findUnique")
      .mockResolvedValueOnce({ ...matchBase } as any);
    const update = vi.spyOn(prisma.match, "update").mockResolvedValueOnce({
      ...matchBase,
      extendedById: "user_a",
      expiresAt: new Date(matchBase.expiresAt.getTime() + 12 * 60 * 60 * 1000),
      conversation: null,
      startedViaPrompt: null
    } as any);

    const result = await extendMatch("match_1", "user_a");
    expect(findUnique).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(1);
    expect(result.extendedById).toBe("user_a");

    vi.spyOn(prisma.match, "findUnique").mockResolvedValueOnce({
      ...matchBase,
      extendedById: "user_a"
    } as any);

    await expect(extendMatch("match_1", "user_b")).rejects.toThrow("Extension already used");
  });

  test("expires matches and marks conversation state", async () => {
    const matchRecords = [
      {
        ...matchBase,
        status: "pending",
        expiresAt: new Date("2025-01-01T00:01:00Z"),
        conversation: { id: "convo", state: "awaiting_first_message" }
      }
    ];
    vi.spyOn(prisma.match, "findMany").mockResolvedValueOnce(matchRecords as any);
    const updateManyMatch = vi.spyOn(prisma.match, "updateMany").mockResolvedValueOnce({ count: 1 } as any);
    const updateManyConversation = vi.spyOn(prisma.conversation, "updateMany").mockResolvedValueOnce({ count: 1 } as any);

    await expireDueMatches(new Date("2025-01-02T00:00:00Z"));

    expect(updateManyMatch).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ["match_1"] } },
        data: expect.objectContaining({ status: "expired" })
      })
    );
    expect(updateManyConversation).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ["convo"] } },
        data: expect.objectContaining({ state: "expired" })
      })
    );
  });
});
