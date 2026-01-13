import { describe, expect, it, vi } from "vitest";

import { publishBatch } from "./domainEventPublisher";

const buildEvent = (overrides: Record<string, unknown> = {}) => ({
  id: "event-1",
  type: "match.created",
  aggregateType: "match",
  aggregateId: "match-1",
  payload: {},
  attempts: 0,
  lastAttemptAt: null,
  createdAt: new Date(),
  publishedAt: null,
  ...overrides,
});

describe("domain event publisher", () => {
  it("marks events as published on success", async () => {
    const now = new Date("2025-01-01T00:00:00Z");
    const db = {
      domainEvent: {
        count: vi.fn().mockResolvedValue(1),
        findMany: vi.fn().mockResolvedValue([buildEvent()]),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        update: vi.fn().mockResolvedValue({}),
      },
    } as any;
    const publish = vi.fn().mockResolvedValue(undefined);

    const result = await publishBatch({
      db,
      publish,
      now,
      useAdvisoryLock: false,
      batchSize: 10,
      maxAttempts: 3,
    });

    expect(result.publishedCount).toBe(1);
    expect(db.domainEvent.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ publishedAt: now, lastError: null }),
      }),
    );
  });

  it("records lastError when publish fails", async () => {
    const db = {
      domainEvent: {
        count: vi.fn().mockResolvedValue(1),
        findMany: vi.fn().mockResolvedValue([buildEvent()]),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        update: vi.fn().mockResolvedValue({}),
      },
    } as any;
    const publish = vi.fn().mockRejectedValue(new Error("boom"));

    const result = await publishBatch({
      db,
      publish,
      useAdvisoryLock: false,
      batchSize: 10,
      maxAttempts: 3,
    });

    expect(result.failedCount).toBe(1);
    expect(db.domainEvent.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ lastError: "boom" }),
      }),
    );
  });
});
