import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import { describeDb } from "../testUtils/describeDb";
import { ensureDatabaseReady } from "../testUtils/ensureDatabaseReady";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;

describeDb("GET /v1/matches/chat/messages (database)", () => {
  const app = createApp();
  const runTag = randomUUID().slice(0, 8);
  const [first, second] = [randomUUID(), randomUUID()].sort();
  const viewerId = first;
  const otherId = second;
  const matchId = randomUUID();
  const messageIds: string[] = [];
  const baseTime = Date.now() - 200 * 60_000;
  const savedFaceCheckMode = process.env.FACE_CHECK_MODE;

  beforeAll(async () => {
    await ensureDatabaseReady();
    // Exercise the real Face Check gate: messaging requires it and both members have passed.
    process.env.FACE_CHECK_MODE = "required_for_messaging";

    for (const id of [viewerId, otherId]) {
      await prisma.user.create({
        data: {
          id,
          email: `chat-history-${runTag}-${id.slice(0, 8)}@example.test`,
          phoneVerified: true,
          phoneVerifiedAt: new Date(),
          selfieStatus: "approved",
          faceCheckStatus: "passed",
          faceCheckPassedAt: new Date(),
        },
      });
    }

    const confirmedAt = new Date(baseTime);
    await prisma.match.create({
      data: {
        id: matchId,
        a: viewerId,
        b: otherId,
        status: "chat_open",
        aChatConfirmedAt: confirmedAt,
        bChatConfirmedAt: confirmedAt,
        chatOpenedAt: confirmedAt,
        closesAt: new Date(baseTime + 60_000),
      },
    });

    const rows = Array.from({ length: 105 }, (_, index) => {
      const id = randomUUID();
      messageIds.push(id);
      return {
        id,
        matchId,
        senderId: index % 2 === 0 ? viewerId : otherId,
        body: `synthetic history ${runTag} #${index + 1}`,
        createdAt: new Date(baseTime + index * 1000),
      };
    });
    await prisma.matchMessage.createMany({ data: rows });
  });

  afterAll(async () => {
    await prisma.matchMessage.deleteMany({ where: { matchId } });
    await prisma.match.deleteMany({ where: { id: matchId } });
    await prisma.userActivityDay.deleteMany({ where: { userId: { in: [viewerId, otherId] } } });
    await prisma.user.deleteMany({ where: { id: { in: [viewerId, otherId] } } });
    if (savedFaceCheckMode === undefined) delete process.env.FACE_CHECK_MODE;
    else process.env.FACE_CHECK_MODE = savedFaceCheckMode;
  });

  it("returns the newest 100 of 105 messages, oldest first, ending with the newest", async () => {
    const token = jwt.sign({ sub: viewerId }, JWT_SECRET);

    const res = await request(app)
      .get("/v1/matches/chat/messages")
      .set("Authorization", `Bearer ${token}`)
      .query({ email: `chat-history-${runTag}@example.test`, matchId });

    expect(res.status).toBe(200);
    const ids = res.body.messages.map((m: { id: string }) => m.id);
    expect(ids).toHaveLength(100);
    expect(ids).toEqual(messageIds.slice(5));
    for (const oldest of messageIds.slice(0, 5)) {
      expect(ids).not.toContain(oldest);
    }
    expect(ids[ids.length - 1]).toBe(messageIds[104]);
    const times = res.body.messages.map((m: { createdAt: string }) => Date.parse(m.createdAt));
    expect(times).toEqual([...times].sort((l, r) => l - r));
    expect(res.body.chat.windowClosed).toBe(false);
  });
});
