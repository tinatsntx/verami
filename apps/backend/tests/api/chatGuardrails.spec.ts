import request from "supertest";
import jwt from "jsonwebtoken";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/db/prisma", () => {
  const user = {
    findUnique: vi.fn(),
    update: vi.fn(),
  };
  const match = {
    findUnique: vi.fn(),
    update: vi.fn(),
  };
  const matchMessage = {
    count: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
  };
  const profile = {
    updateMany: vi.fn(),
  };
  const moderationSignal = {
    create: vi.fn(),
  };
  const domainEvent = {
    create: vi.fn(),
  };
  const prisma = { user, match, matchMessage, profile, moderationSignal, domainEvent, $transaction: vi.fn() };
  prisma.$transaction.mockImplementation(async (callback: any) => callback(prisma));
  return { prisma };
});

import { prisma } from "../../src/db/prisma";
import { createApp } from "../../src/app";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;

const app = createApp();
const prismaMock = vi.mocked(prisma, true);

describe("chat guardrails", () => {
  beforeEach(() => {
    process.env.ABUSE_GUARDRAILS_ENABLED = "1";
    process.env.JOB_SOLICITATION_COOLDOWN_THRESHOLD = "2";
    process.env.JOB_SOLICITATION_COOLDOWN_SECONDS = "86400";

    prismaMock.user.findUnique.mockReset();
    prismaMock.user.update.mockReset();
    prismaMock.match.findUnique.mockReset();
    prismaMock.matchMessage.count.mockReset();
    prismaMock.matchMessage.findMany.mockReset();
    prismaMock.profile.updateMany.mockReset();
    prismaMock.moderationSignal.create.mockReset();
    prismaMock.moderationSignal.create.mockResolvedValue({ id: "signal-1" } as any);
    prismaMock.domainEvent.create.mockReset();
    prismaMock.$transaction.mockClear();
    prismaMock.moderationSignal.create.mockResolvedValue({ id: "signal-1" } as any);
  });

  it("returns needs_edit when early message contains book a call", async () => {
    const token = jwt.sign({ sub: "user-1" }, JWT_SECRET);
    prismaMock.user.findUnique.mockResolvedValue({
      id: "user-1",
      solicitationStrikes: 0,
      lastSolicitationAt: null,
      profile: { bio: null },
      phoneVerified: true,
      selfieStatus: "approved",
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
    prismaMock.matchMessage.findMany.mockResolvedValue([]);

    const res = await request(app)
      .post("/v1/matches/chat/messages")
      .set("Authorization", `Bearer ${token}`)
      .send({
        email: "user-1@example.com",
        matchId: "match-1",
        body: "We should book a call this week.",
      })
      .expect(422);

    expect(res.body.code).toBe("MESSAGE_NEEDS_EDIT_SOLICITATION");
    expect(prismaMock.moderationSignal.create).toHaveBeenCalled();
  });

  it("returns cooldown when user exceeded threshold", async () => {
    const token = jwt.sign({ sub: "user-1" }, JWT_SECRET);
    prismaMock.user.findUnique.mockResolvedValue({
      id: "user-1",
      solicitationStrikes: 2,
      lastSolicitationAt: new Date(Date.now() - 60 * 1000),
      profile: { bio: null },
      phoneVerified: true,
      selfieStatus: "approved",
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

    const res = await request(app)
      .post("/v1/matches/chat/messages")
      .set("Authorization", `Bearer ${token}`)
      .send({
        email: "user-1@example.com",
        matchId: "match-1",
        body: "Hello there",
      })
      .expect(429);

    expect(res.body.code).toBe("MESSAGING_COOLDOWN_SOLICITATION");
  });
});

