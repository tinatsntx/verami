import { describe, expect, test, vi, beforeEach } from "vitest";
import { requireRecentReauth } from "../src/middleware/requireRecentReauth";
import type { Request, Response, NextFunction } from "express";
import * as reauth from "../src/lib/reauth";

describe("requireRecentReauth middleware", () => {
  let req: Partial<Request>;
  let res: Partial<Response>;
  let next: NextFunction;

  beforeEach(() => {
    vi.restoreAllMocks();

    req = {
      header: vi.fn(),
      user: { sub: "user-123" }
    } as unknown as Partial<Request>;

    res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis()
    } as unknown as Partial<Response>;

    next = vi.fn();
  });

  test("returns 401 if user is not authenticated", () => {
    req.user = undefined;

    requireRecentReauth(req as Request, res as Response, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "UNAUTHENTICATED" });
    expect(next).not.toHaveBeenCalled();
  });

  test("returns 428 if verifyRecentReauth fails", () => {
    vi.spyOn(reauth, "verifyRecentReauth").mockReturnValue(false);
    (req.header as any).mockImplementation((name: string) => {
      if (name === "x-session-reauth") return "123456789";
      if (name === "x-session-reauth-signature") return "invalid-signature";
      return undefined;
    });

    requireRecentReauth(req as Request, res as Response, next);

    expect(reauth.verifyRecentReauth).toHaveBeenCalledWith("user-123", "123456789", "invalid-signature");
    expect(res.status).toHaveBeenCalledWith(428);
    expect(res.json).toHaveBeenCalledWith({ error: "RECENT_REAUTH_REQUIRED" });
    expect(next).not.toHaveBeenCalled();
  });

  test("calls next() if verifyRecentReauth succeeds", () => {
    vi.spyOn(reauth, "verifyRecentReauth").mockReturnValue(true);
    (req.header as any).mockImplementation((name: string) => {
      if (name === "x-session-reauth") return "123456789";
      if (name === "x-session-reauth-signature") return "valid-signature";
      return undefined;
    });

    requireRecentReauth(req as Request, res as Response, next);

    expect(reauth.verifyRecentReauth).toHaveBeenCalledWith("user-123", "123456789", "valid-signature");
    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
  });
});
