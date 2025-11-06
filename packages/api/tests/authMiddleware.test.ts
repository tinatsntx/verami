import { describe, expect, test } from "vitest";
import { authMiddleware } from "../src/middleware/auth";
import type { Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../src/config/env";

const next = () => undefined;

describe("authMiddleware", () => {
  test("rejects missing header", () => {
    const req = { headers: {} } as unknown as Request;
    const res = mockResponse();
    authMiddleware(req, res, next);
    expect(res.statusCode).toBe(401);
  });

  test("accepts valid token", () => {
    const token = jwt.sign({ sub: "user-1" }, env.JWT_SECRETS[0] ?? "changeme");
    const req = { headers: { authorization: `Bearer ${token}` } } as unknown as Request;
    const res = mockResponse();
    const nextSpy = { called: false };
    authMiddleware(req, res, () => {
      nextSpy.called = true;
    });
    expect(nextSpy.called).toBe(true);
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
