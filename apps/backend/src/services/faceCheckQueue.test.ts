import { describe, expect, it, vi } from "vitest";

import { recoverInterruptedFaceCheckAttempts } from "./faceCheckQueue";

describe("Face Check queue recovery", () => {
  it("atomically re-enqueues only stale processing attempts it claims", async () => {
    const now = new Date("2026-08-28T03:00:00.000Z");
    const staleUpdatedAt = new Date("2026-08-28T02:55:00.000Z");
    const findMany = vi.fn().mockResolvedValue([
      { id: "attempt-claimed", updatedAt: staleUpdatedAt },
      { id: "attempt-lost", updatedAt: staleUpdatedAt },
    ]);
    const updateMany = vi.fn()
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    const enqueue = vi.fn().mockReturnValue(true);

    const recovered = await recoverInterruptedFaceCheckAttempts({
      db: { faceCheckAttempt: { findMany, updateMany } },
      now,
      staleAfterMs: 120_000,
      enqueue,
    });

    expect(recovered).toBe(1);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: "processing",
          updatedAt: { lte: new Date("2026-08-28T02:58:00.000Z") },
        },
      }),
    );
    expect(updateMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: {
          id: "attempt-claimed",
          status: "processing",
          updatedAt: staleUpdatedAt,
        },
      }),
    );
    expect(enqueue).toHaveBeenCalledOnce();
    expect(enqueue).toHaveBeenCalledWith("attempt-claimed");
  });
});
