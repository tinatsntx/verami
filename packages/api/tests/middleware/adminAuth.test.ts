import { describe, expect, test, vi, beforeEach } from "vitest";
import { adminAuthMiddleware } from "../../src/middleware/adminAuth";
import type { Request, Response } from "express";

vi.mock("../../src/config/env", () => {
  return {
    env: {
      ADMIN_API_TOKEN: "secret",
      ADMIN_IP_ALLOWLIST: []
    }
  };
});

import { env } from "../../src/config/env";

function mockResponse() {
  const res: any = {
    statusCode: 200,
    body: null,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: any) {
      this.body = body;
      return this;
    }
  };
  return res;
}

describe("adminAuthMiddleware", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    env.ADMIN_API_TOKEN = "secret";
    env.ADMIN_IP_ALLOWLIST = [];
  });

  test("accepts valid token and allowlisted IP", () => {
    env.ADMIN_IP_ALLOWLIST = ["127.0.0.1"];
    const req: any = { header: vi.fn().mockReturnValue("secret"), ip: "127.0.0.1" };
    const res = mockResponse();
    const next = vi.fn();
    adminAuthMiddleware(req, res, next);
    expect(next).toHaveBeenCalled();
  });

  test("accepts valid token when IP allowlist is empty", () => {
    env.ADMIN_IP_ALLOWLIST = [];
    const req: any = { header: vi.fn().mockReturnValue("secret"), ip: "127.0.0.1" };
    const res = mockResponse();
    const next = vi.fn();
    adminAuthMiddleware(req, res, next);
    expect(next).toHaveBeenCalled();
  });

  test("rejects missing header", () => {
    const req: any = { header: vi.fn().mockReturnValue(undefined), ip: "127.0.0.1" };
    const res = mockResponse();
    const next = vi.fn();
    adminAuthMiddleware(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({ error: "FORBIDDEN" });
  });

  test("rejects invalid token", () => {
    const req: any = { header: vi.fn().mockReturnValue("wrong-secret"), ip: "127.0.0.1" };
    const res = mockResponse();
    const next = vi.fn();
    adminAuthMiddleware(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({ error: "FORBIDDEN" });
  });

  test("rejects when token is not configured", () => {
    env.ADMIN_API_TOKEN = undefined as any;
    const req: any = { header: vi.fn().mockReturnValue("secret"), ip: "127.0.0.1" };
    const res = mockResponse();
    const next = vi.fn();
    adminAuthMiddleware(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(501);
    expect(res.body).toEqual({ error: "ADMIN_API_NOT_CONFIGURED" });
  });

  test("rejects when IP is not in allowlist", () => {
    env.ADMIN_IP_ALLOWLIST = ["10.0.0.1"];
    const req: any = { header: vi.fn().mockReturnValue("secret"), ip: "127.0.0.1" };
    const res = mockResponse();
    const next = vi.fn();
    adminAuthMiddleware(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({ error: "FORBIDDEN" });
  });

  test("normalizes ipv6 localhost", () => {
    env.ADMIN_IP_ALLOWLIST = ["127.0.0.1"];
    const req: any = { header: vi.fn().mockReturnValue("secret"), ip: "::ffff:127.0.0.1" };
    const res = mockResponse();
    const next = vi.fn();
    adminAuthMiddleware(req, res, next);
    expect(next).toHaveBeenCalled();
  });

  test("handles empty ip when allowlist is present", () => {
    env.ADMIN_IP_ALLOWLIST = ["127.0.0.1"];
    const req: any = { header: vi.fn().mockReturnValue("secret"), ip: undefined };
    const res = mockResponse();
    const next = vi.fn();
    adminAuthMiddleware(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({ error: "FORBIDDEN" });
  });
});
