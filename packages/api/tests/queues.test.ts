import { beforeEach, describe, expect, test, vi } from "vitest";

describe("queue initialization", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  test("does not create redis-backed queues until explicitly requested", async () => {
    const queueCtor = vi.fn(() => ({ name: "verami-default" }));
    const getRedis = vi.fn(() => ({ kind: "redis-client" }));

    vi.doMock("bullmq", () => ({
      Queue: queueCtor
    }));
    vi.doMock("../src/lib/redis", () => ({
      getRedis
    }));

    const queuesModule = await import("../src/lib/queues");

    expect(getRedis).not.toHaveBeenCalled();
    expect(queueCtor).not.toHaveBeenCalled();

    const firstQueue = queuesModule.getDefaultQueue();
    const secondQueue = queuesModule.getDefaultQueue();

    expect(firstQueue).toBe(secondQueue);
    expect(getRedis).toHaveBeenCalledTimes(1);
    expect(queueCtor).toHaveBeenCalledTimes(1);
    expect(queueCtor).toHaveBeenCalledWith("verami-default", {
      connection: { kind: "redis-client" }
    });
  });
});
