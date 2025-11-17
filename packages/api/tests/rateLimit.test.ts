import { describe, expect, test, vi } from "vitest";
import { rateLimit } from "../src/middleware/rateLimit";

function createRes() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn()
  };
}

describe("rateLimit middleware", () => {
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
});
