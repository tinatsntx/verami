import request from "supertest";
import jwt from "jsonwebtoken";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../../src/app";
import { prisma } from "../../src/db/prisma";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;

const app = createApp();

const userFindUniqueMock = vi.spyOn(prisma.user, "findUnique");
const userUpdateMock = vi.spyOn(prisma.user, "update");
const matchFindUniqueMock = vi.spyOn(prisma.match, "findUnique");
const matchMessageCountMock = vi.spyOn(prisma.matchMessage, "count");
const matchMessageFindManyMock = vi.spyOn(prisma.matchMessage, "findMany");
const profileUpdateManyMock = vi.spyOn(prisma.profile, "updateMany");
const moderationSignalCreateMock = vi.spyOn(prisma.moderationSignal, "create");
const domainEventCreateMock = vi.spyOn(prisma.domainEvent, "create");
const transactionMock = vi.spyOn(prisma, "$transaction");
const memberBlockFindFirstMock = vi.spyOn(prisma.memberBlock, "findFirst");
const MATCH_ID = "44444444-4444-4444-8444-444444444444";

const originalFaceCheckMode = process.env.FACE_CHECK_MODE;

describe("chat guardrails", () => {
  afterEach(() => {
    if (originalFaceCheckMode === undefined) delete process.env.FACE_CHECK_MODE;
    else process.env.FACE_CHECK_MODE = originalFaceCheckMode;
  });

  beforeEach(() => {
    process.env.ABUSE_GUARDRAILS_ENABLED = "1";
    process.env.JOB_SOLICITATION_COOLDOWN_THRESHOLD = "2";
    process.env.JOB_SOLICITATION_COOLDOWN_SECONDS = "86400";
    // Other suites set FACE_CHECK_MODE on the shared process.env; pin it so this spec never reaches the DB-backed face-check lookup.
    process.env.FACE_CHECK_MODE = "off";

    userFindUniqueMock.mockReset();
    userUpdateMock.mockReset();
    matchFindUniqueMock.mockReset();
    matchMessageCountMock.mockReset();
    matchMessageFindManyMock.mockReset();
    profileUpdateManyMock.mockReset();
    moderationSignalCreateMock.mockReset();
    domainEventCreateMock.mockReset();
    transactionMock.mockReset();

    moderationSignalCreateMock.mockResolvedValue({ id: "signal-1" } as any);
    userUpdateMock.mockResolvedValue({ id: "user-1" } as any);
    profileUpdateManyMock.mockResolvedValue({ count: 1 } as any);
    domainEventCreateMock.mockResolvedValue({ id: "event-1" } as any);
    transactionMock.mockImplementation(async (callback: any) => callback(prisma));
    memberBlockFindFirstMock.mockResolvedValue(null);
  });

  it("returns needs_edit when early message contains book a call", async () => {
    const token = jwt.sign({ sub: "user-1" }, JWT_SECRET);
    userFindUniqueMock.mockResolvedValue({
      id: "user-1",
      solicitationStrikes: 0,
      lastSolicitationAt: null,
      profile: { bio: null },
      phoneVerified: true,
      selfieStatus: "approved",
      planStatus: "active_paid",
      membershipActiveUntil: null,
    } as any);
    matchFindUniqueMock.mockResolvedValue({
      id: MATCH_ID,
      a: "user-1",
      b: "user-2",
      aChatConfirmedAt: new Date(),
      bChatConfirmedAt: new Date(),
      chatOpenedAt: null,
    } as any);
    matchMessageCountMock.mockResolvedValue(0);
    matchMessageFindManyMock.mockResolvedValue([]);

    const res = await request(app)
      .post("/v1/matches/chat/messages")
      .set("Authorization", `Bearer ${token}`)
      .send({
        email: "user-1@example.com",
        matchId: MATCH_ID,
        body: "We should book a call this week.",
      })
      .expect(422);

    expect(res.body.code).toBe("MESSAGE_NEEDS_EDIT_SOLICITATION");
    expect(moderationSignalCreateMock).toHaveBeenCalled();
  });

  it("returns cooldown when user exceeded threshold", async () => {
    const token = jwt.sign({ sub: "user-1" }, JWT_SECRET);
    userFindUniqueMock.mockResolvedValue({
      id: "user-1",
      solicitationStrikes: 2,
      lastSolicitationAt: new Date(Date.now() - 60 * 1000),
      profile: { bio: null },
      phoneVerified: true,
      selfieStatus: "approved",
      planStatus: "active_paid",
      membershipActiveUntil: null,
    } as any);
    matchFindUniqueMock.mockResolvedValue({
      id: MATCH_ID,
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
        matchId: MATCH_ID,
        body: "Hello there",
      })
      .expect(429);

    expect(res.body.code).toBe("MESSAGING_COOLDOWN_SOLICITATION");
  });
});
