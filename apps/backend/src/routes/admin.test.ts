import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import { describeDb } from "../testUtils/describeDb";
import { ensureDatabaseReady } from "../testUtils/ensureDatabaseReady";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;
process.env.EXPERIMENTS_ENABLED = "1";

describeDb("admin match ops metrics", () => {
  const app = createApp();
  const adminId = "40000000-0000-0000-0000-000000000001";
  const userAId = "40000000-0000-0000-0000-000000000002";
  const userBId = "40000000-0000-0000-0000-000000000003";
  const token = jwt.sign({ sub: adminId, roles: ["admin"] }, JWT_SECRET);
  let matchId = "";
  let experimentId = "";
  let planId = "";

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

    await prisma.profile.createMany({
      data: [
        {
          userId: userAId,
          displayName: "Avery",
          birthdate: new Date("1993-02-14"),
          bio: "Warm communicator who likes direct plans.",
        },
        {
          userId: userBId,
          displayName: "Jordan",
          birthdate: new Date("1992-08-09"),
          bio: "Intentional dater with a low-pressure style.",
        },
      ],
      skipDuplicates: true,
    });

    await prisma.valuesMap.createMany({
      data: [
        {
          userId: userAId,
          map: {
            city: "Dallas",
            state: "TX",
            relationship_intent: "long_term",
            values: ["kindness", "consistency"],
            interests: ["coffee", "walks"],
          },
        },
        {
          userId: userBId,
          map: {
            city: "Dallas",
            state: "TX",
            relationship_intent: "long_term",
            values: ["kindness", "consistency"],
            interests: ["coffee", "live music"],
          },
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

    const plan = await prisma.datePlan.create({
      data: {
        matchId,
        activity: "Coffee",
        venue: "Oak Cliff",
        startsAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
        status: "confirmed",
      },
      select: { id: true },
    });
    planId = plan.id;

    await prisma.feedback.create({
      data: {
        dateId: planId,
        fromUser: userAId,
        scores: {
          followUpInterest: "yes",
          connection: 4,
          logistics: 4,
          feltSafe: 5,
        },
        notes: "Conversation felt easy after the plan.",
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

    const experiment = await prisma.experiment.create({
      data: {
        key: "match_ranker_v1",
        active: true,
        allocation: [
          { variant: "control", weight: 50 },
          { variant: "stability_rcfa", weight: 50 },
        ] as any,
      },
      select: { id: true },
    });
    experimentId = experiment.id;

    await prisma.experimentAssignment.createMany({
      data: [
        {
          experimentId,
          userId: userAId,
          variant: "stability_rcfa",
          reason: "auto",
        },
        {
          experimentId,
          userId: userBId,
          variant: "control",
          reason: "auto",
        },
      ],
    });

    await prisma.experimentExposure.createMany({
      data: [
        {
          experimentId,
          userId: userAId,
          variant: "stability_rcfa",
          surface: "match_slate",
        },
        {
          experimentId,
          userId: userBId,
          variant: "control",
          surface: "match_slate",
        },
      ],
    });

    await prisma.experimentOutcome.createMany({
      data: [
        {
          experimentId,
          userId: userAId,
          variant: "stability_rcfa",
          type: "successful_date",
        },
        {
          experimentId,
          userId: userBId,
          variant: "control",
          type: "chat_open",
        },
      ],
    });
  });

  afterAll(async () => {
    await prisma.experimentOutcome.deleteMany({ where: { experimentId } });
    await prisma.experimentExposure.deleteMany({ where: { experimentId } });
    await prisma.experimentAssignment.deleteMany({ where: { experimentId } });
    await prisma.experiment.deleteMany({ where: { id: experimentId } });
    await prisma.feedback.deleteMany({ where: { dateId: planId } });
    await prisma.datePlan.deleteMany({ where: { id: planId } });
    await prisma.matchFeedback.deleteMany({ where: { matchId } });
    await prisma.dateStake.deleteMany({ where: { matchId } });
    await prisma.matchMessage.deleteMany({ where: { matchId } });
    await prisma.match.deleteMany({ where: { id: matchId } });
    await prisma.userActivityDay.deleteMany({ where: { userId: { in: [adminId, userAId, userBId] } } });
    await prisma.$executeRawUnsafe('DELETE FROM "user_match_metrics" WHERE user_id IN ($1::uuid, $2::uuid)', userAId, userBId)
      .catch(() => undefined);
    await prisma.$executeRawUnsafe('DELETE FROM "match_system_kpi_daily"')
      .catch(() => undefined);
    await prisma.valuesMap.deleteMany({ where: { userId: { in: [userAId, userBId] } } });
    await prisma.profile.deleteMany({ where: { userId: { in: [userAId, userBId] } } });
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
    expect(response.body?.metrics?.latest?.dateStakeAuthorizations).toBeGreaterThanOrEqual(1);
    expect(response.body?.metrics?.latest?.successfulDatesPer100VerifiedActiveUsers).not.toBeNull();
    expect(Array.isArray(response.body?.metrics?.alerts)).toBe(true);
    expect(response.body?.metrics?.derivedRates?.firstMessageRate).not.toBeNull();
    expect(Array.isArray(response.body?.metrics?.trend)).toBe(true);
    expect(response.body?.metrics?.trend?.length).toBeGreaterThan(0);
  });

  it("returns match ranking rollout status and experiment breakouts", async () => {
    const response = await request(app)
      .get("/api/admin/experiments/match-ranking/rollout")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    expect(response.body?.ok).toBe(true);
    expect(response.body?.key).toBe("match_ranker_v1");
    expect(response.body?.featureFlags?.rcfaEnabled).toBe(true);
    expect(response.body?.canonicalBackend?.service).toBe("apps/backend");
    expect(response.body?.experiment?.allocation).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          variant: "stability_rcfa",
          baseVariant: "stability",
          rcfaRankingEnabled: true,
        }),
      ]),
    );
    expect(response.body?.assignments).toEqual(
      expect.arrayContaining([expect.objectContaining({ variant: "stability_rcfa", count: 1 })]),
    );
    expect(response.body?.outcomes).toEqual(
      expect.arrayContaining([expect.objectContaining({ variant: "stability_rcfa", type: "successful_date", count: 1 })]),
    );
  });

  it("returns a concierge workspace with member and match dossiers", async () => {
    const response = await request(app)
      .get(`/api/admin/concierge/workspace?matchId=${matchId}&memberId=${userAId}`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    expect(response.body?.ok).toBe(true);
    expect(response.body?.workspace?.queue?.matches).toEqual(
      expect.arrayContaining([expect.objectContaining({ matchId })]),
    );
    expect(response.body?.workspace?.member?.member?.id).toBe(userAId);
    expect(response.body?.workspace?.member?.member?.displayName).toBe("Avery");
    expect(response.body?.workspace?.member?.nextBestActions?.length).toBeGreaterThan(0);
    expect(response.body?.workspace?.match?.match?.matchId).toBe(matchId);
    expect(response.body?.workspace?.match?.members).toEqual(
      expect.arrayContaining([expect.objectContaining({ displayName: "Jordan" })]),
    );
    expect(response.body?.workspace?.match?.plan?.feedbacks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          memberId: userAId,
          followUpInterest: "yes",
          connection: 4,
        }),
      ]),
    );
  });
});
