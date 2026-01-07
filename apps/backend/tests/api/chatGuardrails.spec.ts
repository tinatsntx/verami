import request from "supertest";
import jwt from "jsonwebtoken";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/db/prisma", () => {
  const user = {
    findUnique: vi.fn(),
  };
  const match = {
    findUnique: vi.fn(),
    update: vi.fn(),
  };
  const matchMessage = {
    count: vi.fn(),
    create: vi.fn(),
  };
  const abuseSignal = {
    findMany: vi.fn(),
    create: vi.fn(),
  };
  return { prisma: { user, match, matchMessage, abuseSignal } };
});

import { prisma } from "../../src/db/prisma";
import { createApp } from "../../src/app";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;

const app = createApp();
const prismaMock = vi.mocked(prisma);

describe("chat guardrails", () => {
  beforeEach(() => {
    process.env.ABUSE_GUARDRAILS_ENABLED = "1";
    process.env.JOB_SOLICITATION_COOLDOWN_THRESHOLD = "3";
    process.env.JOB_SOLICITATION_COOLDOWN_SECONDS = "86400";

    prismaMock.user.findUnique.mockReset();
    prismaMock.match.findUnique.mockReset();
    prismaMock.matchMessage.count.mockReset();
    prismaMock.abuseSignal.findMany.mockReset();
    prismaMock.abuseSignal.create.mockReset();
  });

  it("returns needs_edit when first message is job solicitation", async () => {
    const token = jwt.sign({ sub: "user-1" }, JWT_SECRET);
    prismaMock.user.findUnique.mockResolvedValue({
      id: "user-1",
      planStatus: "active_paid",
      membershipActiveUntil: null
    } as any);
    prismaMock.match.findUnique.mockResolvedValue({
      id: "match-1",
      a: "user-1",
      b: "user-2",
      aChatConfirmedAt: new Date(),
      bChatConfirmedAt: new Date(),
      chatOpenedAt: null,
    } as any);
    prismaMock.matchMessage.count.mockResolvedValue(0);
    prismaMock.abuseSignal.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

    const res = await request(app)
      .post("/v1/matches/chat/messages")
      .set("Authorization", `Bearer ${token}`)
      .send({
        email: "user-1@example.com",
        matchId: "match-1",
        body: "Can you refer me?",
      })
      .expect(422);

    expect(res.body.code).toBe("MESSAGE_NEEDS_EDIT_JOB_SOLICITATION");
    expect(prismaMock.abuseSignal.create).toHaveBeenCalled();
  });

  it("returns cooldown when user exceeded threshold", async () => {
    process.env.JOB_SOLICITATION_COOLDOWN_THRESHOLD = "1";

    const token = jwt.sign({ sub: "user-1" }, JWT_SECRET);
    prismaMock.user.findUnique.mockResolvedValue({
      id: "user-1",
      planStatus: "active_paid",
      membershipActiveUntil: null
    } as any);
    prismaMock.match.findUnique.mockResolvedValue({
      id: "match-1",
      a: "user-1",
      b: "user-2",
      aChatConfirmedAt: new Date(),
      bChatConfirmedAt: new Date(),
      chatOpenedAt: null,
    } as any);
    prismaMock.matchMessage.count.mockResolvedValue(0);
    prismaMock.abuseSignal.findMany.mockResolvedValue([
      { createdAt: new Date(Date.now() - 60 * 1000) }
    ] as any);

    const res = await request(app)
      .post("/v1/matches/chat/messages")
      .set("Authorization", `Bearer ${token}`)
      .send({
        email: "user-1@example.com",
        matchId: "match-1",
        body: "Hello there",
      })
      .expect(429);

    expect(res.body.code).toBe("MESSAGING_COOLDOWN_JOB_SOLICITATION");
  });
});
