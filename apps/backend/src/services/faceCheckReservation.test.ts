import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "../db/prisma";
import { clearFaceCheckStepKey, saveFaceCheckStepKey } from "./faceCheck";

const attemptId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "11111111-1111-4111-8111-111111111111";
const updatedAt = new Date("2026-08-28T01:00:00.000Z");
const storageKey = `verification/facecheck/${userId}/${attemptId}-front.jpg`;

const findUniqueMock = vi.spyOn(prisma.faceCheckAttempt, "findUnique");
const updateManyMock = vi.spyOn(prisma.faceCheckAttempt, "updateMany");

function pendingAttempt(overrides: Record<string, unknown> = {}) {
  return {
    userId,
    status: "pending",
    challengeSteps: ["front", "left", "right"],
    stepNonces: { front: "nonce-front" },
    stepCapturedAt: {},
    stepHashes: {},
    selfieKeys: {},
    expiresAt: new Date(Date.now() + 60_000),
    updatedAt,
    ...overrides,
  } as any;
}

describe("Face Check media reservations", () => {
  beforeEach(() => {
    findUniqueMock.mockReset();
    updateManyMock.mockReset();
  });

  afterAll(() => {
    findUniqueMock.mockRestore();
    updateManyMock.mockRestore();
  });

  it("atomically reserves the storage key before upload", async () => {
    findUniqueMock.mockResolvedValue(pendingAttempt());
    updateManyMock.mockResolvedValue({ count: 1 });

    await expect(
      saveFaceCheckStepKey({
        attemptId,
        userId,
        step: "front",
        key: storageKey,
        nonce: "nonce-front",
        contentHash: "hash-front",
      }),
    ).resolves.toEqual({ capturedSteps: 1, totalSteps: 3 });

    expect(updateManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: attemptId, userId, updatedAt },
        data: expect.objectContaining({
          selfieKeys: { front: storageKey },
          stepHashes: { front: "hash-front" },
        }),
      }),
    );
  });

  it("rejects a reservation when another request wins the optimistic update", async () => {
    findUniqueMock.mockResolvedValue(pendingAttempt());
    updateManyMock.mockResolvedValue({ count: 0 });

    await expect(
      saveFaceCheckStepKey({
        attemptId,
        userId,
        step: "front",
        key: storageKey,
        nonce: "nonce-front",
      }),
    ).rejects.toThrow("facecheck_step_already_uploaded");
  });

  it("only clears the reservation that still references the failed upload key", async () => {
    findUniqueMock.mockResolvedValue(
      pendingAttempt({
        selfieKeys: { front: storageKey, left: "verification/facecheck/left.jpg" },
        stepCapturedAt: { front: "2026-08-28T01:00:00.000Z", left: "2026-08-28T01:00:01.000Z" },
        stepHashes: { front: "hash-front", left: "hash-left" },
      }),
    );
    updateManyMock.mockResolvedValue({ count: 1 });

    await expect(
      clearFaceCheckStepKey({ attemptId, userId, step: "front", key: storageKey }),
    ).resolves.toBe(true);

    expect(updateManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: attemptId, userId, updatedAt },
        data: expect.objectContaining({
          selfieKeys: { left: "verification/facecheck/left.jpg" },
          stepHashes: { left: "hash-left" },
        }),
      }),
    );
  });
});
