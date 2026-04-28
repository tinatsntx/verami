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
  const userBToken = jwt.sign({ sub: userBId }, JWT_SECRET);
  let matchId = "";
  let experimentId = "";
  let planId = "";
  let conciergeActionId = "";
  let warmIntroActionId = "";
  let guidedNudgeActionId = "";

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
    if (conciergeActionId) {
      await prisma.adminAudit.deleteMany({ where: { entityType: "concierge_action", entityId: conciergeActionId } });
    }
    if (warmIntroActionId) {
      await prisma.adminAudit.deleteMany({ where: { entityType: "concierge_action", entityId: warmIntroActionId } });
    }
    if (guidedNudgeActionId) {
      await prisma.adminAudit.deleteMany({ where: { entityType: "concierge_action", entityId: guidedNudgeActionId } });
    }
    await prisma.conciergeAction.deleteMany({ where: { targetId: { in: [userAId, matchId] } } });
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

  it("creates, updates, and surfaces durable concierge action history", async () => {
    const createResponse = await request(app)
      .post("/api/admin/concierge/actions")
      .set("Authorization", `Bearer ${token}`)
      .send({
        targetType: "match",
        targetId: matchId,
        actionType: "match_plan_support",
        status: "needs_action",
        summary: "Confirm the coffee plan before day-of reminders.",
        body: "Check that both members still agree on Oak Cliff and Thursday evening.",
        reasonTags: ["plan_pending", "day_of_follow_through"],
        assignedTo: "ops-owner-1",
      })
      .expect(201);

    conciergeActionId = createResponse.body?.item?.id ?? "";
    expect(createResponse.body?.ok).toBe(true);
    expect(createResponse.body?.item?.status).toBe("needs_action");
    expect(createResponse.body?.item?.assignedTo).toBe("ops-owner-1");

    const updateResponse = await request(app)
      .patch(`/api/admin/concierge/actions/${conciergeActionId}`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        status: "waiting_on_member",
        summary: "Waiting on Jordan to confirm the final time window.",
        draftText: "Quick check-in: does Thursday at 6 still work for both of you?",
        draftProvenance: {
          suggestedPromptFamily: "light_plan_ask",
          suggestedDraftPosture: "direct_reversible",
          chosenPromptFamily: "specific_plan_proposal",
          followedSuggestedFamily: false,
          overrideReason: "needed_more_direct_tone",
        },
      })
      .expect(200);

    expect(updateResponse.body?.item?.status).toBe("waiting_on_member");
    expect(updateResponse.body?.item?.draftText).toContain("Thursday at 6");
    expect(updateResponse.body?.item?.draftProvenance).toEqual(
      expect.objectContaining({
        suggestedPromptFamily: "light_plan_ask",
        chosenPromptFamily: "specific_plan_proposal",
        followedSuggestedFamily: false,
        overrideReason: "needed_more_direct_tone",
      }),
    );

    const workspaceResponse = await request(app)
      .get(`/api/admin/concierge/workspace?matchId=${matchId}&memberId=${userAId}`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    expect(workspaceResponse.body?.workspace?.viewerAdminId).toBe(adminId);
    expect(workspaceResponse.body?.workspace?.queue?.bucketCounts?.waiting_on_member).toBeGreaterThanOrEqual(1);
    expect(workspaceResponse.body?.workspace?.queue?.matches).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          matchId,
          queueState: expect.objectContaining({
            bucket: "waiting_on_member",
            latestAction: expect.objectContaining({
              id: conciergeActionId,
              status: "waiting_on_member",
              assignedTo: "ops-owner-1",
            }),
          }),
        }),
      ]),
    );
    expect(workspaceResponse.body?.workspace?.actions?.match?.activeAction).toEqual(
      expect.objectContaining({
        id: conciergeActionId,
        status: "waiting_on_member",
      }),
    );
    expect(workspaceResponse.body?.workspace?.actions?.match?.history).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: conciergeActionId,
          actionType: "match_plan_support",
          draftProvenance: expect.objectContaining({
            followedSuggestedFamily: false,
            overrideReason: "needed_more_direct_tone",
          }),
        }),
      ]),
    );
    expect(workspaceResponse.body?.workspace?.actions?.match?.timeline).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ eventType: "concierge_action.create" }),
        expect.objectContaining({
          eventType: "concierge_action.update",
          status: "waiting_on_member",
          draftProvenance: expect.objectContaining({
            followedSuggestedFamily: false,
          }),
        }),
      ]),
    );
  });

  it("persists warm intro packets and guided nudge lifecycle state for the workspace", async () => {
    const firstWarmIntroResponse = await request(app)
      .post("/api/admin/concierge/actions")
      .set("Authorization", `Bearer ${token}`)
      .send({
        targetType: "match",
        targetId: matchId,
        actionType: "warm_intro_packet",
        status: "waiting_on_member",
        workflowStatus: "ready",
        audience: "both",
        summary: "Warm intro packet ready for both members.",
        body: "Operator-only note about shared fit.",
        reasonTags: ["intro_ready", "shared_fit"],
        assignedTo: "ops-owner-1",
        memberContent: {
          headline: "This match already has enough signal to feel easy to start.",
          whyThisCouldWork: [
            "Both members want a long-term connection and low-pressure first plans.",
            "Their stated values overlap on consistency and kindness.",
          ],
          conversationStarter: "Ask what a simple first date looks like for them this week.",
          goodNextStep: "Keep the first move to one easy question and one public plan idea.",
          safetyNote: "Keep any first plan public until details feel settled.",
        },
      })
      .expect(201);

    warmIntroActionId = firstWarmIntroResponse.body?.item?.id ?? "";
    expect(firstWarmIntroResponse.body?.item?.workflowStatus).toBe("ready");
    expect(firstWarmIntroResponse.body?.item?.warmIntro).toEqual(
      expect.objectContaining({
        status: "ready",
        audience: "both",
        headline: "This match already has enough signal to feel easy to start.",
      }),
    );

    const secondWarmIntroResponse = await request(app)
      .post("/api/admin/concierge/actions")
      .set("Authorization", `Bearer ${token}`)
      .send({
        targetType: "match",
        targetId: matchId,
        actionType: "warm_intro_packet",
        status: "waiting_on_member",
        workflowStatus: "ready",
        audience: "member_b",
        summary: "Refined warm intro packet for Jordan.",
        body: "Use the member-b version now that Jordan is the quieter side.",
        reasonTags: ["intro_ready", "member_b"],
        assignedTo: "ops-owner-1",
        memberContent: {
          headline: "Jordan now has the clearest opener to keep this conversation moving.",
          whyThisCouldWork: [
            "The match already has reciprocal interest without needing a bigger push.",
          ],
          conversationStarter: "Reply with one easy preference and one time window.",
          goodNextStep: "Use a low-pressure reply before trying to confirm a plan.",
          safetyNote: null,
        },
      })
      .expect(201);

    const latestWarmIntroId = secondWarmIntroResponse.body?.item?.id ?? "";
    expect(latestWarmIntroId).toBeTruthy();

    const guidedNudgeCreateResponse = await request(app)
      .post("/api/admin/concierge/actions")
      .set("Authorization", `Bearer ${token}`)
      .send({
        targetType: "match",
        targetId: matchId,
        actionType: "guided_nudge",
        status: "needs_action",
        workflowStatus: "drafted",
        summary: "Drafted a low-pressure nudge for the quieter side.",
        body: "Only use if the thread stays one-sided through tomorrow.",
        reasonTags: ["needs_warm_nudge", "quiet_thread"],
        assignedTo: "ops-owner-1",
        draftProvenance: {
          suggestedPromptFamily: "momentum_nudge",
          suggestedDraftPosture: "soft_scaffold",
          chosenPromptFamily: "momentum_nudge",
          followedSuggestedFamily: true,
        },
        draftText:
          "Hi Jordan - if you are still open to this match, one simple reply is enough to keep it moving.",
      })
      .expect(201);

    guidedNudgeActionId = guidedNudgeCreateResponse.body?.item?.id ?? "";
    expect(guidedNudgeCreateResponse.body?.item?.guidedNudge).toEqual(
      expect.objectContaining({
        status: "drafted",
      }),
    );
    expect(guidedNudgeCreateResponse.body?.item?.draftProvenance).toEqual(
      expect.objectContaining({
        suggestedPromptFamily: "momentum_nudge",
        chosenPromptFamily: "momentum_nudge",
        followedSuggestedFamily: true,
        overrideReason: null,
      }),
    );

    const guidedNudgeUpdateResponse = await request(app)
      .patch(`/api/admin/concierge/actions/${guidedNudgeActionId}`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        status: "waiting_on_member",
        workflowStatus: "sent_via_existing_channel",
        summary: "Logged the guided nudge as sent through an existing operator channel.",
      })
      .expect(200);

    expect(guidedNudgeUpdateResponse.body?.item?.workflowStatus).toBe("sent_via_existing_channel");

    await request(app)
      .post(`/v1/me/matches/${matchId}/warm-intro-viewed`)
      .set("Authorization", `Bearer ${userBToken}`)
      .expect(200);

    await request(app)
      .post(`/v1/me/matches/${matchId}/warm-intro-response`)
      .set("Authorization", `Bearer ${userBToken}`)
      .send({ intent: "need_help" })
      .expect(200);

    const workspaceResponse = await request(app)
      .get(`/api/admin/concierge/workspace?matchId=${matchId}&memberId=${userBId}`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    expect(workspaceResponse.body?.workspace?.actions?.match?.history).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: warmIntroActionId,
          actionType: "warm_intro_packet",
          workflowStatus: "superseded",
          warmIntro: expect.objectContaining({
            status: "superseded",
          }),
        }),
        expect.objectContaining({
          id: latestWarmIntroId,
          actionType: "warm_intro_packet",
          workflowStatus: "ready",
          warmIntro: expect.objectContaining({
            status: "ready",
            audience: "member_b",
          }),
        }),
        expect.objectContaining({
          id: guidedNudgeActionId,
          actionType: "guided_nudge",
          workflowStatus: "sent_via_existing_channel",
          guidedNudge: expect.objectContaining({
            status: "sent_via_existing_channel",
          }),
        }),
      ]),
    );
    expect(workspaceResponse.body?.workspace?.actions?.match?.timeline).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ eventType: "concierge_intro.superseded", actionId: warmIntroActionId }),
        expect.objectContaining({ eventType: "concierge_intro.viewed", actionId: latestWarmIntroId }),
        expect.objectContaining({
          eventType: "concierge_intro.responded",
          actionId: latestWarmIntroId,
        }),
        expect.objectContaining({
          eventType: "concierge_action.update",
          actionId: guidedNudgeActionId,
          workflowStatus: "sent_via_existing_channel",
        }),
      ]),
    );
    expect(workspaceResponse.body?.workspace?.queue?.matches).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          matchId,
          queueState: expect.objectContaining({
            bucket: "needs_action",
          }),
          warmIntroLoop: expect.objectContaining({
            status: "concierge_help_requested",
            label: "Concierge help requested",
            memberStates: expect.arrayContaining([
              expect.objectContaining({
                memberId: userBId,
                responseIntent: "need_help",
                lifecycleStatus: "intro_need_help",
              }),
            ]),
          }),
        }),
      ]),
    );
    expect(workspaceResponse.body?.workspace?.member?.warmIntroLoops).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          matchId,
          label: "Concierge help requested",
        }),
      ]),
    );
    expect(workspaceResponse.body?.workspace?.match?.warmIntroLoop).toEqual(
      expect.objectContaining({
        status: "concierge_help_requested",
        conversionSignals: expect.arrayContaining([
          expect.stringContaining("asked for help opening"),
        ]),
      }),
    );
  });

  it("rejects invalid guided nudge workflow updates even when actionType is omitted", async () => {
    const createResponse = await request(app)
      .post("/api/admin/concierge/actions")
      .set("Authorization", `Bearer ${token}`)
      .send({
        targetType: "match",
        targetId: matchId,
        actionType: "guided_nudge",
        status: "needs_action",
        workflowStatus: "drafted",
        summary: "Draft a gentle follow-up for the quieter side.",
        draftText:
          "Hi Jordan - if you're still open to this, one simple reply is enough to keep it moving.",
      })
      .expect(201);

    const actionId = createResponse.body?.item?.id ?? "";
    expect(actionId).toBeTruthy();

    const response = await request(app)
      .patch(`/api/admin/concierge/actions/${actionId}`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        workflowStatus: "ready",
      })
      .expect(400);

    expect(response.body?.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ["workflowStatus"],
          message:
            "Guided nudge status must be drafted, copied, sent_via_existing_channel, or dismissed.",
        }),
      ]),
    );
  });
});
