import { afterEach, describe, expect, it, vi } from "vitest";

import { prisma } from "../db/prisma";
import { Prisma } from "../prismaClient";
import { applyMembershipCredit } from "./referralProgram";

function duplicateError(target: string[]) {
  return new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
    code: "P2002",
    clientVersion: "5.22.0",
    meta: { target },
  });
}

describe("referral membership credit idempotency", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("persists the founding dedupe key in the same transaction as the membership update", async () => {
    const userUpdate = vi.fn().mockResolvedValue({});
    const creditCreate = vi.fn().mockResolvedValue({});
    vi.spyOn(prisma, "$transaction").mockImplementation(async (callback: unknown) => {
      if (typeof callback !== "function") throw new Error("unexpected batch transaction");
      return callback({
        user: {
          findUnique: vi.fn().mockResolvedValue({
            membershipActiveUntil: null,
            membershipStatus: "INACTIVE",
            planStatus: "inactive",
          }),
          update: userUpdate,
        },
        creditLedger: { create: creditCreate },
      });
    });

    await applyMembershipCredit({
      userId: "11111111-1111-4111-8111-111111111111",
      months: 2,
      source: "FOUNDING",
      type: "FOUNDING",
      dedupeKey: "founding:11111111-1111-4111-8111-111111111111",
    });

    expect(userUpdate).toHaveBeenCalledOnce();
    expect(creditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        type: "FOUNDING",
        dedupeKey: "founding:11111111-1111-4111-8111-111111111111",
      }),
    });
  });

  it("treats a concurrent dedupe-key conflict as an already-applied credit", async () => {
    const activeUntil = new Date("2026-10-07T12:00:00.000Z");
    vi.spyOn(prisma, "$transaction").mockRejectedValue(duplicateError(["dedupe_key"]));
    vi.spyOn(prisma.user, "findUnique").mockResolvedValue({
      membershipActiveUntil: activeUntil,
    } as never);

    const result = await applyMembershipCredit({
      userId: "11111111-1111-4111-8111-111111111111",
      months: 2,
      source: "FOUNDING",
      type: "FOUNDING",
      dedupeKey: "founding:11111111-1111-4111-8111-111111111111",
    });

    expect(result).toEqual(activeUntil);
  });

  it("does not swallow unrelated unique-constraint failures", async () => {
    const error = duplicateError(["some_other_unique_key"]);
    vi.spyOn(prisma, "$transaction").mockRejectedValue(error);

    await expect(
      applyMembershipCredit({
        userId: "11111111-1111-4111-8111-111111111111",
        months: 2,
        source: "FOUNDING",
        type: "FOUNDING",
        dedupeKey: "founding:11111111-1111-4111-8111-111111111111",
      }),
    ).rejects.toBe(error);
  });
});
