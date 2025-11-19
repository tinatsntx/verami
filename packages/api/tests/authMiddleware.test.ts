import { describe, expect, test, vi } from "vitest";
import { authMiddleware } from "../src/middleware/auth";
import type { Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../src/config/env";

const ensureSessionActiveMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("../src/services/sessionRegistry", () => ({
  ensureSessionActive: ensureSessionActiveMock
}));

const next = () => undefined;

describe("authMiddleware", () => {
  beforeEach(() => {
    ensureSessionActiveMock.mockReset();
    ensureSessionActiveMock.mockResolvedValue(undefined);
  });

  test("rejects missing header", () => {
    const req = { headers: {} } as unknown as Request;
    const res = mockResponse();
    authMiddleware(req, res, next);
    expect(res.statusCode).toBe(401);
  });

  test("accepts valid token", async () => {
    ensureSessionActiveMock.mockResolvedValueOnce(undefined);
    const token = jwt.sign({ sub: "user-1" }, env.JWT_SECRETS[0] ?? "changeme");
    const req = { headers: { authorization: `Bearer ${token}` } } as unknown as Request;
    const res = mockResponse();
    const nextSpy = { called: false };
    await new Promise<void>((resolve) => {
      authMiddleware(req, res, () => {
        nextSpy.called = true;
        resolve();
      });
    });
    expect(nextSpy.called).toBe(true);
  });

  test("rejects revoked session", async () => {
    ensureSessionActiveMock.mockRejectedValueOnce(new Error("SESSION_REVOKED"));
    const token = jwt.sign({ sub: "user-2" }, env.JWT_SECRETS[0] ?? "changeme");
    const req = { headers: { authorization: `Bearer ${token}` } } as unknown as Request;
    const res = mockResponse();
    authMiddleware(req, res, () => undefined);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(res.statusCode).toBe(401);
  });
});

function mockResponse(): Response & { statusCode: number } {
  const res = {
    statusCode: 200,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json() {
      return this;
    }
  };
  return res as unknown as Response & { statusCode: number };
}
