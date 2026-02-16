import { beforeEach, describe, expect, test, vi } from "vitest";
import { FeatureFlagSDK } from "../src/featureFlags/sdk";
import { prisma } from "../src/lib/prisma";

describe("FeatureFlagSDK", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(prisma.featureFlag, "findMany").mockResolvedValue([
      { name: "opening_moves_v1", enabled: true } as any
    ]);
  });

  test("returns default flags when DB empty", async () => {
    vi.spyOn(prisma.featureFlag, "findMany").mockResolvedValueOnce([]);
    const sdk = new FeatureFlagSDK(0);
    const flags = await sdk.getAll();
    expect(flags.opening_moves_v1).toBe(false);
  });

  test("caches DB values", async () => {
    const sdk = new FeatureFlagSDK(0);
    const flags = await sdk.getAll();
    expect(flags.opening_moves_v1).toBe(true);
  });

  test("kill switch env overrides", async () => {
    process.env.KILL_SWITCH_OPENING_MOVES_V1 = "true";
    const sdk = new FeatureFlagSDK(0);
    const enabled = await sdk.isEnabled("opening_moves_v1");
    expect(enabled).toBe(false);
    delete process.env.KILL_SWITCH_OPENING_MOVES_V1;
  });
});
