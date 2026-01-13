import request from "supertest";
import jwt from "jsonwebtoken";
import { beforeAll, afterAll, expect, it, vi } from "vitest";

vi.mock("../services/paypalClient.js", () => ({
  createPaypalOrder: vi.fn(async () => ({
    id: "order_test",
    links: [{ rel: "approve", href: "https://example.com/approve" }]
  })),
  authorizePaypalOrder: vi.fn(async (orderId: string) => ({ id: `${orderId}_auth` })),
  capturePaypalAuthorization: vi.fn(async () => ({})),
  voidPaypalAuthorization: vi.fn(async () => ({})),
  verifyPaypalWebhookSignature: vi.fn(async () => true),
  createPaypalSubscription: vi.fn(),
  createPaypalPlan: vi.fn(),
  createPaypalProduct: vi.fn(),
  fetchPaypalSubscription: vi.fn(),
  resolveAppUrl: vi.fn((path: string) => `http://example.com${path}`)
}));

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import { describeDb } from "../testUtils/describeDb";
import { ensureDatabaseReady } from "../testUtils/ensureDatabaseReady";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;

const tokenFor = (userId: string) => jwt.sign({ sub: userId }, JWT_SECRET);

describeDb("auth and gating", () => {
  const app = createApp();
  const inactiveId = "00000000-0000-0000-0000-000000000010";
  const unverifiedId = "00000000-0000-0000-0000-000000000011";
  const verifiedId = "00000000-0000-0000-0000-000000000012";

  beforeAll(async () => {
    await ensureDatabaseReady();
    await prisma.user.deleteMany({ where: { id: { in: [inactiveId, unverifiedId, verifiedId] } } });
    await prisma.user.createMany({
      data: [
        {
          id: inactiveId,
          email: "inactive@example.com",
          planStatus: "inactive",
          phoneVerified: false,
          selfieStatus: "none",
          launchMode: "IN_PILOT"
        },
        {
          id: unverifiedId,
          email: "unverified@example.com",
          planStatus: "active_paid",
          phoneVerified: false,
          selfieStatus: "pending",
          launchMode: "IN_PILOT"
        },
        {
          id: verifiedId,
          email: "verified@example.com",
          planStatus: "active_paid",
          phoneVerified: true,
          phoneVerifiedAt: new Date(),
          selfieStatus: "approved",
          launchMode: "IN_PILOT"
        }
      ]
    });
  });

  afterAll(async () => {
    await prisma.stakeIntent.deleteMany({});
    await prisma.user.deleteMany({ where: { id: { in: [inactiveId, unverifiedId, verifiedId] } } });
  });

  it("rejects missing token with 401", async () => {
    const res = await request(app).get("/api/identity/status").expect(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
  });

  it("rejects inactive membership with 403", async () => {
    const token = tokenFor(inactiveId);
    const res = await request(app)
      .get("/v1/concierge")
      .set("Authorization", `Bearer ${token}`)
      .expect(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
    expect(res.body.error.details?.reason).toBe("membership_required");
  });

  it("rejects identity gating when phone/selfie incomplete", async () => {
    const token = tokenFor(unverifiedId);
    const res = await request(app)
      .post("/api/stakes/hold")
      .set("Authorization", `Bearer ${token}`)
      .send({ dateId: "00000000-0000-0000-0000-000000000099" })
      .expect(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
    expect(res.body.error.details?.reason).toBe("phone_verification_required");
  });

  it("allows identity + membership and returns 200", async () => {
    const token = tokenFor(verifiedId);
    const res = await request(app)
      .post("/api/stakes/hold")
      .set("Authorization", `Bearer ${token}`)
      .send({ dateId: "00000000-0000-0000-0000-000000000098" })
      .expect(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.stakeIntentId).toBeDefined();
  });
});

