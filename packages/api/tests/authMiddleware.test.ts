import { describe, expect, test, vi } from "vitest";
import { authMiddleware } from "../src/middleware/auth";
import type { Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../src/config/env";
import * as sessionRegistry from "../src/services/sessionRegistry";

const next = () => undefined;

describe("authMiddleware", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(sessionRegistry, "ensureSessionActive").mockResolvedValue(undefined);
  });

  test("rejects missing header", () => {
    const req = { headers: {}, ip: "127.0.0.1" } as unknown as Request;
    const res = mockResponse();
    authMiddleware(req, res, next);
    expect(res.statusCode).toBe(401);
  });

  test("accepts valid token", async () => {
    vi.spyOn(sessionRegistry, "ensureSessionActive").mockResolvedValueOnce(undefined);
    const token = jwt.sign({ sub: "user-1" }, env.JWT_SECRETS[0] ?? "changeme");
    const req = { headers: { authorization: `Bearer ${token}` }, ip: "127.0.0.2" } as unknown as Request;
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
    vi.spyOn(sessionRegistry, "ensureSessionActive").mockRejectedValueOnce(new Error("SESSION_REVOKED"));
    const token = jwt.sign({ sub: "user-2" }, env.JWT_SECRETS[0] ?? "changeme");
    const req = { headers: { authorization: `Bearer ${token}` }, ip: "127.0.0.3" } as unknown as Request;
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
