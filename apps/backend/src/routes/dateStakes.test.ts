import request from "supertest";
import { createApp } from "../app";
import { prisma } from "../db/prisma";

describe("date-stakes routes (basic)", () => {
  const app = createApp();
  const matchId = "00000000-0000-0000-0000-000000000001";
  const initiatorId = "00000000-0000-0000-0000-000000000002";
  const counterpartId = "00000000-0000-0000-0000-000000000003";

  beforeAll(async () => {
    await prisma.user.createMany({
      data: [
        { id: initiatorId, email: "init@example.com" },
        { id: counterpartId, email: "count@example.com" }
      ],
      skipDuplicates: true
    });
    await prisma.match.create({
      data: { id: matchId, a: initiatorId, b: counterpartId, status: "pending" }
    });
  });

  afterAll(async () => {
    await prisma.dateStake.deleteMany({});
    await prisma.match.deleteMany({ where: { id: matchId } });
    await prisma.user.deleteMany({ where: { id: { in: [initiatorId, counterpartId] } } });
    await prisma.$disconnect();
  });

  it("rejects initiate if users not in match", async () => {
    const res = await request(app)
      .post("/api/date-stakes/initiate")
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
});
