import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "../db/prisma";
import { recordUserActivity } from "./userActivity";

describe("recordUserActivity", () => {
  const TEST_USER_ID = "11111111-1111-4111-8111-111111111111";
  const activityCreateManyMock = vi.spyOn(prisma.userActivityDay, "createMany");
  const userUpdateManyMock = vi.spyOn(prisma.user, "updateMany");

  beforeEach(() => {
    process.env.NODE_ENV = "test";
    activityCreateManyMock.mockReset();
    userUpdateManyMock.mockReset();
    userUpdateManyMock.mockResolvedValue({ count: 1 } as never);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("swallows database_url initialization errors outside production", async () => {
    activityCreateManyMock.mockRejectedValue(new Error('Environment variable not found: DATABASE_URL.'));

    const req = {
      headers: { "user-agent": "vitest-agent" },
      ip: "127.0.0.1",
    } as any;

    await expect(recordUserActivity(TEST_USER_ID, req)).resolves.toBeUndefined();
  });

  it("rethrows unexpected persistence errors", async () => {
    activityCreateManyMock.mockRejectedValue(new Error("boom"));

    const req = {
      headers: { "user-agent": "vitest-agent" },
      ip: "127.0.0.1",
    } as any;

    await expect(recordUserActivity(TEST_USER_ID, req)).rejects.toThrow("boom");
  });
});
