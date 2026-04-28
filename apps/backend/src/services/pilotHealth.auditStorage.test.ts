import { beforeEach, describe, expect, it, vi } from "vitest";

import type { RegionLaunchConfig } from "../prismaClient";

const prismaMocks = vi.hoisted(() => ({
  adminAuditFindMany: vi.fn(),
}));

vi.mock("../db/prisma", () => ({
  prisma: {
    adminAudit: {
      findMany: prismaMocks.adminAuditFindMany,
    },
  },
}));

import { getRecentLaunchChanges } from "./pilotHealth";

const region = { regionKey: "dfw" } as RegionLaunchConfig;

describe("pilot health audit storage reads", () => {
  beforeEach(() => {
    prismaMocks.adminAuditFindMany.mockReset();
  });

  it("treats missing admin audit storage as an empty launch change history", async () => {
    prismaMocks.adminAuditFindMany.mockRejectedValue({ code: "P2021" });

    await expect(getRecentLaunchChanges(region, 1, 0)).resolves.toEqual([]);
  });

  it("still surfaces unexpected launch change read failures", async () => {
    prismaMocks.adminAuditFindMany.mockRejectedValue(new Error("database unavailable"));

    await expect(getRecentLaunchChanges(region, 1, 0)).rejects.toThrow("database unavailable");
  });
});
