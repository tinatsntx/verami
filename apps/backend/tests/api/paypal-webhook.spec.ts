import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/db/prisma", () => {
  const paypalWebhookEvent = {
    findUnique: vi.fn(),
    upsert: vi.fn(),
  };
  const paypalSubscription = {
    findUnique: vi.fn(),
    upsert: vi.fn(),
  };
  const user = {
    findUnique: vi.fn(),
  };
  return { prisma: { paypalWebhookEvent, paypalSubscription, user } };
});

vi.mock("../../src/services/paypalClient.js", () => {
  return {
    verifyPaypalWebhookSignature: vi.fn(),
  };
});

vi.mock("../../src/services/membershipService", () => ({
  applyMembershipStatus: vi.fn(),
}));

vi.mock("../../src/services/paypalSubscriptionService.js", () => ({
  deriveMembershipFromPaypalEvent: vi.fn().mockReturnValue({ planStatus: "active_paid", nextBillingTime: null }),
}));

import { prisma } from "../../src/db/prisma";
import { verifyPaypalWebhookSignature } from "../../src/services/paypalClient.js";
import { createApp } from "../../src/app";

const app = createApp();
const prismaMock = vi.mocked(prisma);
const verifySignatureMock = vi.mocked(verifyPaypalWebhookSignature);

describe("PayPal webhook", () => {
  beforeEach(() => {
    process.env.PAYPAL_WEBHOOK_ID = "wh-123";
    verifySignatureMock.mockReset();
    prismaMock.paypalWebhookEvent.findUnique.mockReset();
    prismaMock.paypalWebhookEvent.upsert.mockReset();
    prismaMock.paypalSubscription.findUnique.mockReset();
    prismaMock.paypalSubscription.upsert.mockReset();
    prismaMock.user.findUnique.mockReset();

    prismaMock.paypalWebhookEvent.findUnique.mockResolvedValue(null as any);
    prismaMock.paypalSubscription.findUnique.mockResolvedValue(null as any);
  });

  const baseEvent = {
    id: "WH-123",
    event_type: "BILLING.SUBSCRIPTION.ACTIVATED",
    resource: {
      id: "I-123",
      custom_id: "user-1",
      status: "ACTIVE",
    },
  };

  it("returns 200 for valid signature without JWT", async () => {
    verifySignatureMock.mockResolvedValue(true);
    prismaMock.user.findUnique.mockResolvedValue({ id: "user-1" } as any);

    await request(app)
      .post("/api/paypal/webhook")
      .set("Content-Type", "application/json")
      .set("paypal-transmission-id", "t-1")
      .set("paypal-transmission-time", "2025-12-16T00:00:00Z")
      .set("paypal-cert-url", "https://example.com/cert")
      .set("paypal-auth-algo", "SHA256")
      .set("paypal-transmission-sig", "sig")
      .send(baseEvent)
      .expect(200);

    expect(verifySignatureMock).toHaveBeenCalled();
    expect(prismaMock.paypalWebhookEvent.upsert).toHaveBeenCalled();
  });

  it("rejects invalid signature", async () => {
    verifySignatureMock.mockResolvedValue(false);
    prismaMock.paypalWebhookEvent.findUnique.mockResolvedValue(null as any);

    const res = await request(app)
      .post("/api/paypal/webhook")
      .set("Content-Type", "application/json")
      .set("paypal-transmission-id", "t-1")
      .set("paypal-transmission-time", "2025-12-16T00:00:00Z")
      .set("paypal-cert-url", "https://example.com/cert")
      .set("paypal-auth-algo", "SHA256")
      .set("paypal-transmission-sig", "sig")
      .send(baseEvent)
      .expect(400);

    expect(res.body).toMatchObject({ ok: false, error: "invalid_signature" });
  });
});
