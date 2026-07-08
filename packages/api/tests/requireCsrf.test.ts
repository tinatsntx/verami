import { describe, expect, test, vi, beforeEach } from "vitest";
import { requireCsrf } from "../src/middleware/requireCsrf";
import type { Request, Response } from "express";
import * as csrfLib from "../src/lib/csrf";

const next = vi.fn();

describe("requireCsrf", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  test("rejects request without user", () => {
    const req = { header: vi.fn() } as unknown as Request;
    const res = mockResponse();
    requireCsrf(req, res, next);
    expect(res.statusCode).toBe(401);
    expect(res._json).toEqual({ error: "UNAUTHENTICATED" });
    expect(next).not.toHaveBeenCalled();
  });

  test("rejects request with invalid token/signature", () => {
    vi.spyOn(csrfLib, "verifyCsrfToken").mockReturnValue(false);
    const req = {
      user: { sub: "user-1" },
      header: vi.fn().mockImplementation((name) => {
        if (name === "x-csrf-token") return "invalid-token";
        if (name === "x-csrf-signature") return "invalid-signature";
        return undefined;
      })
    } as unknown as Request;
    const res = mockResponse();
    requireCsrf(req, res, next);
    expect(res.statusCode).toBe(403);
    expect(res._json).toEqual({ error: "CSRF_CHECK_FAILED" });
    expect(next).not.toHaveBeenCalled();
    expect(csrfLib.verifyCsrfToken).toHaveBeenCalledWith("user-1", "invalid-token", "invalid-signature");
  });

  test("accepts request with valid token/signature", () => {
    vi.spyOn(csrfLib, "verifyCsrfToken").mockReturnValue(true);
    const req = {
      user: { sub: "user-1" },
      header: vi.fn().mockImplementation((name) => {
        if (name === "x-csrf-token") return "valid-token";
        if (name === "x-csrf-signature") return "valid-signature";
        return undefined;
      })
    } as unknown as Request;
    const res = mockResponse();
    requireCsrf(req, res, next);
    expect(next).toHaveBeenCalled();
    expect(res.statusCode).toBe(200);
    expect(csrfLib.verifyCsrfToken).toHaveBeenCalledWith("user-1", "valid-token", "valid-signature");
  });

  test("handles missing headers", () => {
    vi.spyOn(csrfLib, "verifyCsrfToken").mockReturnValue(false);
    const req = {
      user: { sub: "user-1" },
      header: vi.fn().mockReturnValue(undefined)
    } as unknown as Request;
    const res = mockResponse();
    requireCsrf(req, res, next);
    expect(res.statusCode).toBe(403);
    expect(res._json).toEqual({ error: "CSRF_CHECK_FAILED" });
    expect(next).not.toHaveBeenCalled();
    expect(csrfLib.verifyCsrfToken).toHaveBeenCalledWith("user-1", undefined, undefined);
  });
});

function mockResponse() {
  const res = {
    statusCode: 200,
    _json: null as any,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(data: any) {
      this._json = data;
      return this;
    }
  };
  return res as unknown as Response & { statusCode: number, _json: any };
}
