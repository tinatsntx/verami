import { describe, expect, test, vi, beforeEach, afterEach } from "vitest";
import { rateLimit } from "../src/middleware/rateLimit";

function createRes() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn()
  };
}

describe("rateLimit middleware", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test("allows requests up to the limit", () => {
    const limiter = rateLimit({ name: "test", limit: 2, windowMs: 1000 });
    const req: any = { user: { sub: "user_1" } };
    const res = createRes();
    const next = vi.fn();

    limiter(req, res as any, next);
    expect(next).toHaveBeenCalledTimes(1);

    limiter(req, res as any, next);
    expect(next).toHaveBeenCalledTimes(2);
    expect(res.status).not.toHaveBeenCalled();
  });

  test("blocks when limit exceeded", () => {
    const limiter = rateLimit({ name: "test", limit: 1, windowMs: 1000 });
    const req: any = { user: { sub: "user_1" } };
    const res = createRes();
    const next = vi.fn();
    limiter(req, res as any, next);
    expect(next).toHaveBeenCalledTimes(1);
    limiter(req, res as any, next);
    expect(res.status).toHaveBeenCalledWith(429);
    expect(res.json).toHaveBeenCalledWith({ error: "RATE_LIMITED", scope: "test", resetAt: expect.any(Number) });
  });

  test("falls back to req.ip if req.user?.sub is not present", () => {
    const limiter = rateLimit({ name: "test", limit: 1, windowMs: 1000 });
    const req: any = { ip: "192.168.1.1" };
    const res = createRes();
    const next = vi.fn();

    limiter(req, res as any, next);
    expect(next).toHaveBeenCalledTimes(1);

    limiter(req, res as any, next);
    expect(res.status).toHaveBeenCalledWith(429);
  });

  test("falls back to 'anonymous' if neither req.user nor req.ip is present", () => {
    const limiter = rateLimit({ name: "test", limit: 1, windowMs: 1000 });
    const req: any = {};
    const res = createRes();
    const next = vi.fn();

    limiter(req, res as any, next);
    expect(next).toHaveBeenCalledTimes(1);

    limiter(req, res as any, next);
    expect(res.status).toHaveBeenCalledWith(429);
  });

  test("limits are independent for different keys", () => {
    const limiter = rateLimit({ name: "test", limit: 1, windowMs: 1000 });

    const req1: any = { user: { sub: "user_1" } };
    const req2: any = { user: { sub: "user_2" } };

    const res1 = createRes();
    const res2 = createRes();

    const next1 = vi.fn();
    const next2 = vi.fn();

    // User 1 uses their limit
    limiter(req1, res1 as any, next1);
    expect(next1).toHaveBeenCalledTimes(1);

    limiter(req1, res1 as any, next1);
    expect(res1.status).toHaveBeenCalledWith(429);

    // User 2 should still be allowed
    limiter(req2, res2 as any, next2);
    expect(next2).toHaveBeenCalledTimes(1);
    expect(res2.status).not.toHaveBeenCalled();
  });

  test("resets bucket and allows requests after windowMs time has passed", () => {
    const limiter = rateLimit({ name: "test", limit: 1, windowMs: 1000 });
    const req: any = { user: { sub: "user_1" } };
    const res = createRes();
    const next = vi.fn();

    vi.setSystemTime(new Date(10000));

    // First request allowed
    limiter(req, res as any, next);
    expect(next).toHaveBeenCalledTimes(1);

    // Second request blocked (limit 1)
    limiter(req, res as any, next);
    expect(res.status).toHaveBeenCalledWith(429);

    // Fast-forward past windowMs
    vi.setSystemTime(new Date(10000 + 1001));

    // Third request allowed because window has passed
    const res2 = createRes();
    const next2 = vi.fn();
    limiter(req, res2 as any, next2);
    expect(next2).toHaveBeenCalledTimes(1);
    expect(res2.status).not.toHaveBeenCalled();
  });
});
