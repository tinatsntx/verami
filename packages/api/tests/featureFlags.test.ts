import { describe, expect, test, vi, beforeEach } from "vitest";
import { FeatureFlagSDK } from "../src/featureFlags/sdk";

const prismaMock = vi.hoisted(() => ({
  findMany: vi.fn().mockResolvedValue([{ name: "opening_moves_v1", enabled: true }])
}));

vi.mock("../src/lib/prisma", () => ({
  prisma: {
    featureFlag: {
      findMany: prismaMock.findMany
    }
  }
}));

describe("FeatureFlagSDK", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("returns default flags when DB empty", async () => {
    prismaMock.findMany.mockResolvedValueOnce([]);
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
