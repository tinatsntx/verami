import request from "supertest";
import jwt from "jsonwebtoken";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import { describeDb } from "../testUtils/describeDb";
import { ensureDatabaseReady } from "../testUtils/ensureDatabaseReady";

process.env.JWT_SECRET = "test-jwt-secret";

describeDb("PayPal route user binding", () => {
  const app = createApp();
  const userId = "30000000-0000-0000-0000-000000000001";
  const otherUserId = "30000000-0000-0000-0000-000000000002";
  const token = jwt.sign({ sub: userId }, process.env.JWT_SECRET!);

  beforeAll(async () => {
    await ensureDatabaseReady();
    await prisma.user.deleteMany({ where: { id: { in: [userId, otherUserId] } } });
    await prisma.user.create({
      data: {
        id: userId,
        email: "paypal-authz@example.com",
      },
    });
  });

  afterAll(async () => {
    await prisma.paypalSubscription.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: { in: [userId, otherUserId] } } });
  });

  it("rejects membership status lookup for a mismatched path userId", async () => {
    const res = await request(app)
      .get(`/api/paypal/subscriptions/user/${otherUserId}`)
      .set("Authorization", `Bearer ${token}`)
      .expect(403);

    expect(res.body.ok).toBe(false);
    expect(res.body.error).toBe("user_id_mismatch");
    expect(typeof res.body.requestId).toBe("string");
  });

  it("rejects subscription creation for a mismatched body userId", async () => {
    const res = await request(app)
      .post("/api/paypal/subscriptions")
      .set("Authorization", `Bearer ${token}`)
      .send({
        userId: otherUserId,
        tier: "VERIFIED",
      })
      .expect(403);

    expect(res.body.ok).toBe(false);
    expect(res.body.error).toBe("user_id_mismatch");
    expect(typeof res.body.requestId).toBe("string");
  });
});

describe("PayPal subscription rate limiting", () => {
  const app = createApp();
  const rateLimitUserId = "30000000-0000-0000-0000-000000009999";
  const rateLimitToken = jwt.sign({ sub: rateLimitUserId }, process.env.JWT_SECRET!);
  const mismatchedPathUserId = "30000000-0000-0000-0000-000000008888";
  let userFindUniqueMock: ReturnType<typeof vi.spyOn>;
  let deletionFindFirstMock: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    userFindUniqueMock = vi.spyOn(prisma.user, "findUnique").mockResolvedValue({
      id: rateLimitUserId,
      email: "paypal-rate-limit@example.com",
    } as never);
    deletionFindFirstMock = vi.spyOn(prisma.accountDeletionRequest, "findFirst").mockResolvedValue(null);
  });

  afterEach(() => {
    userFindUniqueMock.mockRestore();
    deletionFindFirstMock.mockRestore();
  });

  it("rate limits repeated mismatched user lookups", async () => {
    let lastResponse: request.Response | null = null;
    for (let i = 0; i < 31; i += 1) {
      lastResponse = await request(app)
        .get(`/api/paypal/subscriptions/user/${mismatchedPathUserId}`)
        .set("Authorization", `Bearer ${rateLimitToken}`);
    }

    expect(lastResponse).not.toBeNull();
    expect(lastResponse?.status).toBe(429);
    expect(lastResponse?.body?.ok).toBe(false);
    expect(lastResponse?.body?.error).toBe("paypal_rate_limited");
    expect(typeof lastResponse?.body?.requestId).toBe("string");
  });
});
