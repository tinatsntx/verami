import { beforeEach, describe, expect, test, vi } from "vitest";
import { adjustRiskScore, ensureUserAllowed } from "../src/services/riskService";
import { prisma } from "../src/lib/prisma";

describe("risk service", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(prisma.riskScore, "findUnique").mockResolvedValue(null as any);
    vi.spyOn(prisma.riskScore, "upsert").mockImplementation(async ({ create }) => ({
      userId: create?.userId ?? "user_risk",
      score: create?.score ?? 0,
      updatedAt: new Date()
    }));
  });

  test("adjustRiskScore tracks severity and restricts when over threshold", async () => {
    const spyFind = vi.spyOn(prisma.riskScore, "findUnique");
    spyFind.mockResolvedValueOnce({ userId: "user_risk", score: 0.8, updatedAt: new Date() } as any);
    vi.spyOn(prisma.riskScore, "upsert").mockResolvedValue({
      userId: "user_risk",
      score: 0.9,
      updatedAt: new Date()
    } as any);

    const summary = await adjustRiskScore("user_risk", 0.95);
    expect(summary.status).toBe("restricted");
  });

  test("ensureUserAllowed throws when restricted", async () => {
    vi.spyOn(prisma.riskScore, "findUnique").mockResolvedValue({
      userId: "user_blocked",
      score: 0.95,
      updatedAt: new Date()
    } as any);

    await expect(ensureUserAllowed("user_blocked")).rejects.toThrow(/restricted/);
  });
});
