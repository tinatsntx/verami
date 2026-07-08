import { describe, expect, test, vi, beforeEach } from "vitest";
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

  test("rejects malformed header", () => {
    const req = { headers: { authorization: "Bearer" }, ip: "127.0.0.2" } as unknown as Request;
    const res = mockResponse();
    authMiddleware(req, res, next);
    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: "Malformed Authorization header" });
  });

  test("rejects invalid token signature", () => {
    const token = jwt.sign({ sub: "user-1" }, "wrong-secret");
    const req = { headers: { authorization: `Bearer ${token}` }, ip: "127.0.0.3" } as unknown as Request;
    const res = mockResponse();
    authMiddleware(req, res, next);
    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: "Invalid token" });
  });

  test("rejects token without sub claim", () => {
    const token = jwt.sign({ noSub: true }, env.JWT_SECRETS[0]);
    const req = { headers: { authorization: `Bearer ${token}` }, ip: "127.0.0.4" } as unknown as Request;
    const res = mockResponse();
    authMiddleware(req, res, next);
    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: "Invalid token" });
  });

  test("enforces rate limit", () => {
    const ip = "127.0.0.5";
    const req = { headers: { authorization: "Bearer valid" }, ip } as unknown as Request;

    for (let i = 0; i < env.RATE_LIMIT_AUTH_PER_MINUTE; i++) {
      const res = mockResponse();
      authMiddleware(req, res, next);
      expect(res.statusCode).not.toBe(429);
    }

    const res = mockResponse();
    authMiddleware(req, res, next);
    expect(res.statusCode).toBe(429);
    expect(res.body).toEqual({ error: "RATE_LIMITED_AUTH", scope: "auth" });
  });

  test("accepts valid token", async () => {
    const token = jwt.sign({ sub: "user-1" }, env.JWT_SECRETS[0]);
    const req = { headers: { authorization: `Bearer ${token}` }, ip: "127.0.0.6" } as unknown as Request;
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

  test("accepts valid token with secondary secret", async () => {
    const backupSecrets = [...env.JWT_SECRETS];
    env.JWT_SECRETS.push("secondary-secret");

    const token = jwt.sign({ sub: "user-1" }, "secondary-secret");
    const req = { headers: { authorization: `Bearer ${token}` }, ip: "127.0.0.7" } as unknown as Request;
    const res = mockResponse();
    const nextSpy = { called: false };

    await new Promise<void>((resolve) => {
      authMiddleware(req, res, () => {
        nextSpy.called = true;
        resolve();
      });
    });
    expect(nextSpy.called).toBe(true);

    env.JWT_SECRETS = backupSecrets;
  });

  test("rejects revoked session", async () => {
    vi.spyOn(sessionRegistry, "ensureSessionActive").mockRejectedValueOnce(new Error("SESSION_REVOKED"));
    const token = jwt.sign({ sub: "user-2" }, env.JWT_SECRETS[0]);
    const req = { headers: { authorization: `Bearer ${token}` }, ip: "127.0.0.8" } as unknown as Request;
    const res = mockResponse();
    authMiddleware(req, res, () => undefined);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(res.statusCode).toBe(401);
  });

  test("passes non-revoked session errors to next middleware", async () => {
    const testError = new Error("DB_CONNECTION_FAILED");
    vi.spyOn(sessionRegistry, "ensureSessionActive").mockRejectedValueOnce(testError);
    const token = jwt.sign({ sub: "user-3" }, env.JWT_SECRETS[0]);
    const req = { headers: { authorization: `Bearer ${token}` }, ip: "127.0.0.9" } as unknown as Request;
    const res = mockResponse();

    const nextSpy = vi.fn();
    authMiddleware(req, res, nextSpy);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(nextSpy).toHaveBeenCalledWith(testError);
    expect(res.statusCode).toBe(200);
  });
});

function mockResponse(): Response & { statusCode: number; body?: any } {
  const res = {
    statusCode: 200,
    body: undefined,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(data: any) {
      this.body = data;
      return this;
    }
  };
  return res as unknown as Response & { statusCode: number; body?: any };
}
