import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import { describeDb } from "../testUtils/describeDb";
import { ensureDatabaseReady } from "../testUtils/ensureDatabaseReady";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;

describeDb("agent persona routes", () => {
  const app = createApp();
  const userId = "31000000-0000-0000-0000-000000000001";
  const partnerId = "31000000-0000-0000-0000-000000000002";
  const token = jwt.sign({ sub: userId }, JWT_SECRET);
  let matchId = "";

  beforeAll(async () => {
    await ensureDatabaseReady();
  });

  beforeEach(async () => {
    process.env.CONCIERGE_MODE = "discovery";
    process.env.RISK_ENGINE_MODE = "observe";
    await prisma.domainEvent.deleteMany({
      where: { aggregateId: { in: [userId, partnerId, matchId].filter(Boolean) } },
    });
    await prisma.agentFeedback.deleteMany({ where: { memberId: userId } });
    await prisma.agentSuggestion.deleteMany({ where: { memberId: userId } });
    await prisma.riskDecision.deleteMany({ where: { memberId: userId } });
    await prisma.matchMessage.deleteMany({ where: { match: { OR: [{ a: userId }, { b: userId }] } } });
    await prisma.match.deleteMany({ where: { OR: [{ a: userId }, { b: userId }] } });
    await prisma.profile.deleteMany({ where: { userId: { in: [userId, partnerId] } } });
    await prisma.valuesMap.deleteMany({ where: { userId: { in: [userId, partnerId] } } });
    await prisma.user.deleteMany({ where: { id: { in: [userId, partnerId] } } });

    await prisma.user.createMany({
      data: [
        {
          id: userId,
          email: "agent-route-user@example.com",
          verified: true,
          intakeComplete: true,
          phoneVerified: true,
          selfieStatus: "approved",
        },
        {
          id: partnerId,
          email: "agent-route-partner@example.com",
          verified: true,
          intakeComplete: true,
          phoneVerified: true,
          selfieStatus: "approved",
        },
      ],
    });
    await prisma.profile.createMany({
      data: [
        {
          userId,
          displayName: "Casey",
          birthdate: new Date("1992-01-01"),
        },
        {
          userId: partnerId,
          displayName: "Ari",
          birthdate: new Date("1993-01-01"),
        },
      ],
    });
    await prisma.valuesMap.createMany({
      data: [
        {
          userId,
          map: {
            values: ["kindness", "curiosity"],
            interests: ["coffee", "live music"],
            chemistry_tags: ["steady pace"],
          } as any,
        },
        {
          userId: partnerId,
          map: {
            values: ["kindness"],
            interests: ["coffee"],
            chemistry_tags: ["steady pace"],
          } as any,
        },
      ],
    });
    const match = await prisma.match.create({
      data: {
        a: userId,
        b: partnerId,
        status: "chat_open",
        aChatConfirmedAt: new Date(),
        bChatConfirmedAt: new Date(),
        chatOpenedAt: new Date(),
      },
      select: { id: true },
    });
    matchId = match.id;
  });

  afterAll(async () => {
    delete process.env.CONCIERGE_MODE;
    delete process.env.RISK_ENGINE_MODE;
    await prisma.$disconnect();
  });

  it("persists Concierge suggestions and emits audit events", async () => {
    const response = await request(app)
      .post("/agent/concierge/suggestions")
      .set("Authorization", `Bearer ${token}`)
      .send({ surface: "discovery", matchId, types: ["why_match", "opener"] })
      .expect(200);

    expect(response.body.enabled).toBe(true);
    expect(response.body.suggestions).toHaveLength(2);
    expect(response.body.suggestions[0]).not.toHaveProperty("score");

    const suggestion = await prisma.agentSuggestion.findFirstOrThrow({
      where: { memberId: userId },
      orderBy: { createdAt: "asc" },
    });
    expect(suggestion.requiresConfirm).toBe(true);

    const event = await prisma.domainEvent.findFirst({
      where: {
        type: "agent.concierge.suggested",
        aggregateId: suggestion.id,
      },
    });
    expect(event).toBeTruthy();
  });

  it("persists Sentinel observe decisions and interstitial events", async () => {
    const response = await request(app)
      .post("/agent/sentinel/risk/evaluate")
      .set("Authorization", `Bearer ${token}`)
      .send({
        action: "message",
        text: "Text me on WhatsApp and open https://bit.ly/date-plan",
      })
      .expect(200);

    expect(response.body.mode).toBe("observe");
    expect(response.body.decision).toBe("challenge");
    expect(response.body.enforced).toBe(false);
    expect(response.body).not.toHaveProperty("score");

    const decision = await prisma.riskDecision.findUniqueOrThrow({
      where: { id: response.body.riskDecisionId },
    });
    expect(decision.decision).toBe("challenge");

    const eventTypes = await prisma.domainEvent.findMany({
      where: {
        aggregateId: response.body.riskDecisionId,
        type: { in: ["agent.sentinel.risk.challenge", "member.messaging.interstitial.shown"] },
      },
      select: { type: true },
    });
    expect(eventTypes.map((event) => event.type).sort()).toEqual([
      "agent.sentinel.risk.challenge",
      "member.messaging.interstitial.shown",
    ]);
  });
});
