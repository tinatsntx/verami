import request from "supertest";
import { vi, it, beforeAll, afterAll, expect } from "vitest";
import jwt from "jsonwebtoken";

const { mockOrder } = vi.hoisted(() => ({ mockOrder: { customId: '', amount: '5.00', currency: 'USD' } }));

vi.mock("../paypal/stakeClient.js", () => ({
  createHold: vi.fn(async (amount: number, currency: string, options: { customId: string }) => {
    mockOrder.customId = options.customId;
    mockOrder.amount = (amount / 100).toFixed(2);
    mockOrder.currency = currency;
    return { id: "ORDER1", status: "APPROVED" };
  }),
  getApprovalLink: vi.fn(() => null),
  getOrder: vi.fn(async () => ({ id: "ORDER1", status: "APPROVED", intent: "AUTHORIZE", links: [],
    purchase_units: [{ custom_id: mockOrder.customId, amount: { value: mockOrder.amount, currency_code: mockOrder.currency } }] })),
  authorizeOrder: vi.fn(async () => ({
    id: "ORDER1",
    purchase_units: [{ payments: { authorizations: [{ id: "AUTH1", status: "CREATED", amount: { value: mockOrder.amount, currency_code: mockOrder.currency } }] } }]
  })),
  voidAuthorization: vi.fn(async () => ({}))
}));

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import { describeDb } from "../testUtils/describeDb";
import { createHold, authorizeOrder, voidAuthorization } from "../paypal/stakeClient.js";
import { ensureDatabaseReady } from "../testUtils/ensureDatabaseReady";

describeDb("date-stakes routes (basic)", () => {
  process.env.JWT_SECRET = "test-jwt-secret";
  const app = createApp();
  const matchId = "00000000-0000-0000-0000-000000000001";
  const initiatorId = "00000000-0000-0000-0000-000000000002";
  const counterpartId = "00000000-0000-0000-0000-000000000003";
  const initiatorToken = jwt.sign({ sub: initiatorId }, process.env.JWT_SECRET!);

  beforeAll(async () => {
    await ensureDatabaseReady();
    await prisma.user.deleteMany({ where: { id: { in: [initiatorId, counterpartId] } } });
    await prisma.user.createMany({
      data: [
        {
          id: initiatorId,
          email: "init@example.com",
          phoneVerified: true,
          selfieStatus: "approved",
          planStatus: "active_paid",
          launchMode: "IN_PILOT"
        },
        {
          id: counterpartId,
          email: "count@example.com",
          phoneVerified: true,
          selfieStatus: "approved",
          planStatus: "active_paid",
          launchMode: "IN_PILOT"
        }
      ]
    });
    await prisma.match.create({
      data: {
        id: matchId,
        a: initiatorId,
        b: counterpartId,
        status: "chat_open",
        chatOpenedAt: new Date(),
      }
    });
    await prisma.matchMessage.create({
      data: {
        matchId,
        senderId: initiatorId,
        body: "Hey, want to lock in a date this week?",
      },
    });
  });

  afterAll(async () => {
    await prisma.matchMessage.deleteMany({ where: { matchId } });
    await prisma.dateStake.deleteMany({});
    await prisma.match.deleteMany({ where: { id: matchId } });
    await prisma.user.deleteMany({ where: { id: { in: [initiatorId, counterpartId] } } });
  });

  it("rejects initiate if users not in match", async () => {
    const res = await request(app)
      .post("/api/date-stakes/initiate")
      .set("Authorization", `Bearer ${initiatorToken}`)
      .send({
        matchId,
        initiatorId,
        counterpartId: "00000000-0000-0000-0000-000000009999",
        amountCents: 500,
        graceWindowHours: 2
      })
      .expect(403);
    expect(res.body.ok).toBeFalsy();
  });

  it("initiates, opts in, authorizes, and cancels with void", async () => {
    const initRes = await request(app)
      .post("/api/date-stakes/initiate")
      .set("Authorization", `Bearer ${initiatorToken}`)
      .send({
        matchId,
        initiatorId,
        counterpartId,
        amountCents: 500,
        graceWindowHours: 2,
        initiatorOptIn: true,
        counterpartOptIn: true
      })
      .expect(200);
    const stakeId = initRes.body.stake.id;

    await request(app)
      .post(`/api/date-stakes/${stakeId}/authorize-paypal`)
      .set("Authorization", `Bearer ${initiatorToken}`)
      .send({})
      .expect(200);

    expect(createHold).toHaveBeenCalled();
    expect(authorizeOrder).toHaveBeenCalled();

    await request(app)
      .post(`/api/date-stakes/${stakeId}/cancel`)
      .set("Authorization", `Bearer ${initiatorToken}`)
      .send({ grace: true })
      .expect(200);

    expect(voidAuthorization).toHaveBeenCalled();
  });
});

