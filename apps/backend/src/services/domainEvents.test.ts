import { describe, expect, it, vi } from "vitest";

import { emitMatchCreated, recordDomainEvent } from "./domainEvents";

describe("domain events", () => {
  it("writes outbox rows with expected metadata", async () => {
    const create = vi.fn().mockResolvedValue({ id: "event-1" });
    const db = { domainEvent: { create } } as any;

    await emitMatchCreated(db, {
      matchId: "match-1",
      userIds: ["user-1", "user-2"],
      status: "chat_pending",
    });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: "match.created",
          aggregateType: "match",
          aggregateId: "match-1",
        }),
      }),
    );
  });

  it("truncates oversized payloads before writing", async () => {
    const create = vi.fn().mockResolvedValue({ id: "event-2" });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const db = { domainEvent: { create } } as any;

    await recordDomainEvent(db, {
      type: "match.created",
      aggregateType: "match",
      aggregateId: "match-2",
      payload: { big: "x".repeat(6000) },
    });

    const payload = create.mock.calls[0][0].data.payload as any;
    expect(payload.truncated).toBe(true);
    warn.mockRestore();
  });
});
