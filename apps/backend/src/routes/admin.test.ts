import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import { describeDb } from "../testUtils/describeDb";
import { ensureDatabaseReady } from "../testUtils/ensureDatabaseReady";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;

describeDb("admin match ops metrics", () => {
  const app = createApp();
  const adminId = "40000000-0000-0000-0000-000000000001";
  const userAId = "40000000-0000-0000-0000-000000000002";
  const userBId = "40000000-0000-0000-0000-000000000003";
  const token = jwt.sign({ sub: adminId, roles: ["admin"] }, JWT_SECRET);
  let matchId = "";

  beforeAll(async () => {
    await ensureDatabaseReady();

    await prisma.user.createMany({
      data: [
        {
          id: adminId,
          email: "admin-match-ops@example.com",
          phoneVerified: true,
          selfieStatus: "approved",
          planStatus: "active_paid",
        },
        {
          id: userAId,
          email: "match-ops-a@example.com",
          phoneVerified: true,
          selfieStatus: "approved",
          planStatus: "active_paid",
        },
        {
          id: userBId,
          email: "match-ops-b@example.com",
          phoneVerified: true,
          selfieStatus: "approved",
          planStatus: "active_paid",
        },
      ],
      skipDuplicates: true,
    });

    const now = new Date();
    await prisma.userActivityDay.createMany({
      data: [
        {
          userId: userAId,
          day: now,
        },
        {
          userId: userBId,
          day: now,
        },
      ],
      skipDuplicates: true,
    });

    const match = await prisma.match.create({
      data: {
        a: userAId,
        b: userBId,
        status: "chat_open",
        chatOpenedAt: now,
      },
      select: { id: true },
    });
    matchId = match.id;

    await prisma.matchMessage.create({
      data: {
        matchId,
        senderId: userAId,
        body: "Want to meet this week?",
        createdAt: now,
      },
    });

    await prisma.dateStake.create({
      data: {
        matchId,
        initiatorId: userAId,
        counterpartId: userBId,
        amountCents: 500,
        currency: "USD",
        status: "released_both",
        graceWindowHours: 24,
        initiatorOptIn: true,
        counterpartOptIn: true,
        authorizedAt: now,
        releasedAt: now,
        completedAt: now,
        ruleOutcome: "both_show",
      },
    });

    await prisma.matchFeedback.create({
      data: {
        email: "match-ops-a@example.com",
        matchId,
        action: "more_like_this",
        createdAt: now,
      },
    });
  });

  afterAll(async () => {
    await prisma.matchFeedback.deleteMany({ where: { matchId } });
    await prisma.dateStake.deleteMany({ where: { matchId } });
    await prisma.matchMessage.deleteMany({ where: { matchId } });
    await prisma.match.deleteMany({ where: { id: matchId } });
    await prisma.userActivityDay.deleteMany({ where: { userId: { in: [adminId, userAId, userBId] } } });
    await prisma.$executeRawUnsafe('DELETE FROM "user_match_metrics" WHERE user_id IN ($1::uuid, $2::uuid)', userAId, userBId)
      .catch(() => undefined);
    await prisma.$executeRawUnsafe('DELETE FROM "match_system_kpi_daily"')
      .catch(() => undefined);
    await prisma.user.deleteMany({ where: { id: { in: [adminId, userAId, userBId] } } });
  });

  it("returns match ops metrics and recent trend", async () => {
    const response = await request(app)
      .get("/api/admin/match-ops/metrics?limit=3")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    expect(response.body?.ok).toBe(true);
    expect(response.body?.metrics?.latest?.verifiedActiveUsers).toBeGreaterThanOrEqual(2);
    expect(response.body?.metrics?.latest?.successfulDates).toBeGreaterThanOrEqual(1);
    expect(response.body?.metrics?.latest?.successfulDatesPer100VerifiedActiveUsers).not.toBeNull();
    expect(Array.isArray(response.body?.metrics?.trend)).toBe(true);
    expect(response.body?.metrics?.trend?.length).toBeGreaterThan(0);
  });
});
