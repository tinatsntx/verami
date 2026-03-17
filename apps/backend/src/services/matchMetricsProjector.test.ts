import { describe, expect, it, vi } from "vitest";

import { DOMAIN_EVENT_TYPES } from "./domainEvents";
import { projectMatchMetricsEvent } from "./matchMetricsProjector";

describe("projectMatchMetricsEvent", () => {
  it("refreshes projections for chat-open events", async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);

    const result = await projectMatchMetricsEvent(
      {
        type: DOMAIN_EVENT_TYPES.matchChatOpened,
        aggregateId: "match-1",
        payload: {
          userIds: [
            "10000000-0000-4000-8000-000000000001",
            "10000000-0000-4000-8000-000000000002",
          ],
        },
      } as any,
      { refresh },
    );

    expect(refresh).toHaveBeenCalledWith({
      userIds: [
        "10000000-0000-4000-8000-000000000001",
        "10000000-0000-4000-8000-000000000002",
      ],
      refreshSystem: true,
    });
    expect(result.skipped).toBe(false);
  });

  it("refreshes only the sender for message events", async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);

    const result = await projectMatchMetricsEvent(
      {
        type: DOMAIN_EVENT_TYPES.messageReceived,
        aggregateId: "message-1",
        payload: {
          senderId: "10000000-0000-4000-8000-000000000009",
        },
      } as any,
      { refresh },
    );

    expect(refresh).toHaveBeenCalledWith({
      userIds: ["10000000-0000-4000-8000-000000000009"],
      refreshSystem: true,
    });
    expect(result.userIds).toEqual(["10000000-0000-4000-8000-000000000009"]);
  });

  it("resolves stake participants when stake events do not include them", async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);
    const db = {
      dateStake: {
        findUnique: vi.fn().mockResolvedValue({
          initiatorId: "10000000-0000-4000-8000-000000000010",
          counterpartId: "10000000-0000-4000-8000-000000000011",
        }),
      },
    } as any;

    const result = await projectMatchMetricsEvent(
      {
        type: DOMAIN_EVENT_TYPES.stakeStatusChanged,
        aggregateId: "stake-1",
        payload: {
          stakeId: "stake-1",
        },
      } as any,
      { db, refresh },
    );

    expect(db.dateStake.findUnique).toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledWith({
      userIds: [
        "10000000-0000-4000-8000-000000000010",
        "10000000-0000-4000-8000-000000000011",
      ],
      refreshSystem: true,
    });
    expect(result.skipped).toBe(false);
  });

  it("skips unrelated events", async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);

    const result = await projectMatchMetricsEvent(
      {
        type: DOMAIN_EVENT_TYPES.matchCreated,
        aggregateId: "match-1",
        payload: {},
      } as any,
      { refresh },
    );

    expect(refresh).not.toHaveBeenCalled();
    expect(result.skipped).toBe(true);
  });
});
