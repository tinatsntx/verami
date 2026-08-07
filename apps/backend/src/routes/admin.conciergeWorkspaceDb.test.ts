import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { createApp } from '../app';
import { prisma } from '../db/prisma';
import { describeDb } from '../testUtils/describeDb';
import { ensureDatabaseReady } from '../testUtils/ensureDatabaseReady';

const JWT_SECRET = 'test-jwt-secret';
process.env.JWT_SECRET = JWT_SECRET;
process.env.EXPERIMENTS_ENABLED = '1';
process.env.FEATURE_CHEMISTRY_V2_MATCH_RERANKING_ENABLED = '1';

const ADMIN_ID = '53000000-0000-0000-0000-000000000001';
const MEMBER_A_ID = '53000000-0000-0000-0000-000000000002';
const MEMBER_B_ID = '53000000-0000-0000-0000-000000000003';
const MEMBER_C_ID = '53000000-0000-0000-0000-000000000004';
const MEMBER_D_ID = '53000000-0000-0000-0000-000000000005';
const MEMBER_E_ID = '53000000-0000-0000-0000-000000000006';
const MEMBER_F_ID = '53000000-0000-0000-0000-000000000007';

const MATCH_MIXED_ID = '53000000-0000-0000-0000-000000000101';
const MATCH_CLEAR_ID = '53000000-0000-0000-0000-000000000102';
const MATCH_STALE_ID = '53000000-0000-0000-0000-000000000103';
const MATCH_SAFETY_ID = '53000000-0000-0000-0000-000000000104';
const MATCH_OLDER_URGENT_ID = '53000000-0000-0000-0000-000000000105';
const FILLER_MATCHES = [
  { id: '53000000-0000-0000-0000-000000000106', a: MEMBER_A_ID, b: MEMBER_D_ID },
  { id: '53000000-0000-0000-0000-000000000107', a: MEMBER_A_ID, b: MEMBER_F_ID },
  { id: '53000000-0000-0000-0000-000000000108', a: MEMBER_B_ID, b: MEMBER_C_ID },
  { id: '53000000-0000-0000-0000-000000000109', a: MEMBER_B_ID, b: MEMBER_D_ID },
  { id: '53000000-0000-0000-0000-000000000110', a: MEMBER_B_ID, b: MEMBER_E_ID },
  { id: '53000000-0000-0000-0000-000000000111', a: MEMBER_B_ID, b: MEMBER_F_ID },
  { id: '53000000-0000-0000-0000-000000000112', a: MEMBER_C_ID, b: MEMBER_E_ID },
  { id: '53000000-0000-0000-0000-000000000113', a: MEMBER_C_ID, b: MEMBER_F_ID },
] as const;
const OLDER_URGENT_ACTION_ID = '53000000-0000-0000-0000-000000000601';

const PLAN_MIXED_ID = '53000000-0000-0000-0000-000000000201';
const PLAN_SAFETY_ID = '53000000-0000-0000-0000-000000000202';
const DATE_STAKE_MIXED_ID = '53000000-0000-0000-0000-000000000301';
const REPORT_SAFETY_ID = '53000000-0000-0000-0000-000000000401';
const MODERATION_CASE_SAFETY_ID = '53000000-0000-0000-0000-000000000501';

const TEST_USER_IDS = [
  ADMIN_ID,
  MEMBER_A_ID,
  MEMBER_B_ID,
  MEMBER_C_ID,
  MEMBER_D_ID,
  MEMBER_E_ID,
  MEMBER_F_ID,
];
const TEST_MATCH_IDS = [
  MATCH_MIXED_ID,
  MATCH_CLEAR_ID,
  MATCH_STALE_ID,
  MATCH_SAFETY_ID,
  MATCH_OLDER_URGENT_ID,
  ...FILLER_MATCHES.map((match) => match.id),
];
const TEST_PLAN_IDS = [PLAN_MIXED_ID, PLAN_SAFETY_ID];
const WORKSPACE_EXPERIMENT_KEYS = [
  'warm_intro_guidance_v1',
  'conversation_reengagement_v1',
  'proposal_assist_v1',
  'chemistry_rerank_v1',
  'concierge_queue_strategy_v1',
];

function adminToken() {
  return jwt.sign({ sub: ADMIN_ID, roles: ['admin'] }, JWT_SECRET);
}

function memberToken() {
  return jwt.sign({ sub: MEMBER_A_ID }, JWT_SECRET);
}

function offsetDate(ms: number) {
  return new Date(Date.now() + ms);
}

function minutesAgo(minutes: number) {
  return offsetDate(-minutes * 60 * 1000);
}

function daysAgo(days: number) {
  return offsetDate(-days * 24 * 60 * 60 * 1000);
}

function daysFromNow(days: number) {
  return offsetDate(days * 24 * 60 * 60 * 1000);
}

function futureInteraction() {
  return offsetDate(60 * 1000);
}

function experimentEntry<T extends { key: string }>(items: T[], key: string) {
  return items.find((item) => item.key === key);
}

function expectNoRawInternals(value: unknown) {
  expect(JSON.stringify(value)).not.toMatch(
    /rawChemistry|rawMetadata|embedding|vector|counterpartPrivateDetail|operatorSecret|secret/i,
  );
}

async function cleanupConciergeWorkspaceSeed() {
  await prisma.adminAudit.deleteMany({
    where: {
      OR: [{ entityId: { in: [...TEST_MATCH_IDS, ...TEST_USER_IDS] } }, { actor: ADMIN_ID }],
    },
  });
  await prisma.conciergeAction.deleteMany({
    where: {
      OR: [
        { targetId: { in: [...TEST_MATCH_IDS, ...TEST_USER_IDS] } },
        { createdBy: ADMIN_ID },
        { updatedBy: ADMIN_ID },
      ],
    },
  });
  await prisma.moderationCaseEvent.deleteMany({
    where: { caseId: MODERATION_CASE_SAFETY_ID },
  });
  await prisma.moderationCase.deleteMany({
    where: { id: MODERATION_CASE_SAFETY_ID },
  });
  await prisma.report.deleteMany({
    where: { id: REPORT_SAFETY_ID },
  });
  await prisma.dateStake.deleteMany({
    where: { OR: [{ id: DATE_STAKE_MIXED_ID }, { matchId: { in: TEST_MATCH_IDS } }] },
  });
  await prisma.feedback.deleteMany({
    where: { dateId: { in: TEST_PLAN_IDS } },
  });
  await prisma.datePlanNextStepDecision.deleteMany({
    where: { planId: { in: TEST_PLAN_IDS } },
  });
  await prisma.datePlanOutcomeResolution.deleteMany({
    where: { planId: { in: TEST_PLAN_IDS } },
  });
  await prisma.datePlanDayOfSignal.deleteMany({
    where: { planId: { in: TEST_PLAN_IDS } },
  });
  await prisma.datePlanResponse.deleteMany({
    where: { planId: { in: TEST_PLAN_IDS } },
  });
  await prisma.datePlan.deleteMany({
    where: { id: { in: TEST_PLAN_IDS } },
  });
  await prisma.matchMessage.deleteMany({
    where: { matchId: { in: TEST_MATCH_IDS } },
  });
  await prisma.match.deleteMany({
    where: { id: { in: TEST_MATCH_IDS } },
  });
  await prisma.matchSlate.deleteMany({
    where: { userId: { in: TEST_USER_IDS } },
  });
  await prisma.experimentOutcome.deleteMany({
    where: { experiment: { key: { in: WORKSPACE_EXPERIMENT_KEYS } } },
  });
  await prisma.experimentExposure.deleteMany({
    where: { experiment: { key: { in: WORKSPACE_EXPERIMENT_KEYS } } },
  });
  await prisma.experimentAssignment.deleteMany({
    where: { experiment: { key: { in: WORKSPACE_EXPERIMENT_KEYS } } },
  });
  await prisma.experiment.deleteMany({
    where: { key: { in: WORKSPACE_EXPERIMENT_KEYS } },
  });
  await prisma.valuesMap.deleteMany({
    where: { userId: { in: TEST_USER_IDS } },
  });
  await prisma.profile.deleteMany({
    where: { userId: { in: TEST_USER_IDS } },
  });
  await prisma.user.deleteMany({
    where: { id: { in: TEST_USER_IDS } },
  });
}

async function seedUser(id: string, email: string) {
  await prisma.$executeRawUnsafe(
    `
      INSERT INTO users (id, email, phone_verified, phone_verified_at, selfie_status, plan_status)
      VALUES ($1::uuid, $2, true, NOW(), 'approved', 'active_paid')
      ON CONFLICT (id) DO UPDATE SET
        email = EXCLUDED.email,
        phone_verified = EXCLUDED.phone_verified,
        phone_verified_at = EXCLUDED.phone_verified_at,
        selfie_status = EXCLUDED.selfie_status,
        plan_status = EXCLUDED.plan_status
    `,
    id,
    email,
  );
}

async function seedUsers() {
  await seedUser(ADMIN_ID, 'admin-concierge-workspace-db@example.com');
  await seedUser(MEMBER_A_ID, 'concierge-workspace-a@example.com');
  await seedUser(MEMBER_B_ID, 'concierge-workspace-b@example.com');
  await seedUser(MEMBER_C_ID, 'concierge-workspace-c@example.com');
  await seedUser(MEMBER_D_ID, 'concierge-workspace-d@example.com');
  await seedUser(MEMBER_E_ID, 'concierge-workspace-e@example.com');
  await seedUser(MEMBER_F_ID, 'concierge-workspace-f@example.com');

  await prisma.profile.createMany({
    data: [
      { userId: MEMBER_A_ID, displayName: 'Avery 3W1', birthdate: new Date('1991-06-01') },
      { userId: MEMBER_B_ID, displayName: 'Blair 3W1', birthdate: new Date('1990-04-02') },
      { userId: MEMBER_C_ID, displayName: 'Casey 3W1', birthdate: new Date('1989-01-03') },
      { userId: MEMBER_D_ID, displayName: 'Devon 3W1', birthdate: new Date('1992-07-04') },
      { userId: MEMBER_E_ID, displayName: 'Emery 3W1', birthdate: new Date('1988-09-05') },
      { userId: MEMBER_F_ID, displayName: 'Finley 3W1', birthdate: new Date('1993-11-06') },
    ],
  });
  await prisma.valuesMap.createMany({
    data: TEST_USER_IDS.filter((id) => id !== ADMIN_ID).map((userId) => ({
      userId,
      map: { city: 'Dallas', state: 'TX', relationshipGoals: ['intentional dating'] } as any,
    })),
  });
}

async function seedExperiments() {
  const proposal = await prisma.experiment.create({
    data: {
      key: 'proposal_assist_v1',
      description: 'DB integration seed for concierge workspace proof',
      active: true,
      startAt: daysAgo(10),
      allocation: [
        { variant: 'control', weight: 50 },
        { variant: 'specific_proposal', weight: 50 },
      ] as any,
    },
    select: { id: true },
  });
  const chemistry = await prisma.experiment.create({
    data: {
      key: 'chemistry_rerank_v1',
      description: 'DB integration seed for concierge workspace proof',
      active: true,
      startAt: daysAgo(10),
      allocation: [
        { variant: 'control', weight: 50 },
        { variant: 'assist', weight: 50 },
      ] as any,
    },
    select: { id: true },
  });
  const queueStrategy = await prisma.experiment.create({
    data: {
      key: 'concierge_queue_strategy_v1',
      description: 'DB integration seed for concierge workspace proof',
      active: true,
      startAt: daysAgo(10),
      allocation: [
        { variant: 'control', weight: 50 },
        { variant: 'follow_through_priority', weight: 50 },
      ] as any,
    },
    select: { id: true },
  });

  await prisma.experimentAssignment.createMany({
    data: [
      {
        experimentId: proposal.id,
        userId: MEMBER_A_ID,
        variant: 'specific_proposal',
        reason: 'db_integration_seed',
        assignedAt: minutesAgo(90),
      },
      {
        experimentId: proposal.id,
        userId: MEMBER_B_ID,
        variant: 'specific_proposal',
        reason: 'db_integration_seed',
        assignedAt: minutesAgo(89),
      },
      {
        experimentId: chemistry.id,
        userId: MEMBER_A_ID,
        variant: 'assist',
        reason: 'db_integration_seed',
        assignedAt: minutesAgo(88),
      },
      {
        experimentId: chemistry.id,
        userId: MEMBER_B_ID,
        variant: 'assist',
        reason: 'db_integration_seed',
        assignedAt: minutesAgo(87),
      },
      {
        experimentId: queueStrategy.id,
        userId: ADMIN_ID,
        variant: 'follow_through_priority',
        reason: 'db_integration_seed',
        assignedAt: minutesAgo(86),
      },
    ],
  });

  await prisma.experimentExposure.createMany({
    data: [
      {
        experimentId: proposal.id,
        userId: MEMBER_A_ID,
        variant: 'specific_proposal',
        surface: 'proposal_assist.exposed:dashboard_messages_plan_readiness:mixed-proof',
        createdAt: minutesAgo(55),
      },
      {
        experimentId: chemistry.id,
        userId: MEMBER_A_ID,
        variant: 'assist',
        surface: 'matches_curated_slate',
        createdAt: minutesAgo(54),
      },
    ],
  });
  await prisma.experimentOutcome.createMany({
    data: [
      {
        experimentId: proposal.id,
        userId: MEMBER_A_ID,
        variant: 'specific_proposal',
        type: 'proposal_assist.responded',
        meta: {
          eventKey: 'mixed-proof',
          rawChemistry: { vector: [0.1, 0.2, 0.3] },
          counterpartPrivateDetail: 'must-not-leak',
        } as any,
        createdAt: minutesAgo(45),
      },
      {
        experimentId: chemistry.id,
        userId: MEMBER_A_ID,
        variant: 'assist',
        type: 'chemistry_rerank.applied',
        meta: { embedding: [0.4, 0.5, 0.6], operatorSecret: 'must-not-leak' } as any,
        createdAt: minutesAgo(44),
      },
    ],
  });
}

async function seedMatches() {
  await prisma.match.createMany({
    data: [
      {
        id: MATCH_MIXED_ID,
        a: MEMBER_A_ID,
        b: MEMBER_B_ID,
        status: 'chat_open',
        createdAt: minutesAgo(70),
        chatOpenedAt: minutesAgo(65),
        closesAt: daysFromNow(2),
      },
      {
        id: MATCH_CLEAR_ID,
        a: MEMBER_C_ID,
        b: MEMBER_D_ID,
        status: 'chat_open',
        createdAt: minutesAgo(50),
        chatOpenedAt: minutesAgo(45),
        closesAt: daysFromNow(2),
      },
      {
        id: MATCH_STALE_ID,
        a: MEMBER_A_ID,
        b: MEMBER_E_ID,
        status: 'chat_open',
        createdAt: daysAgo(8),
        chatOpenedAt: daysAgo(8),
        closesAt: daysFromNow(2),
      },
      {
        id: MATCH_SAFETY_ID,
        a: MEMBER_E_ID,
        b: MEMBER_F_ID,
        status: 'chat_open',
        createdAt: minutesAgo(40),
        chatOpenedAt: minutesAgo(35),
        closesAt: daysFromNow(2),
      },
      {
        id: MATCH_OLDER_URGENT_ID,
        a: MEMBER_A_ID,
        b: MEMBER_C_ID,
        status: 'chat_open',
        createdAt: daysAgo(12),
        chatOpenedAt: daysAgo(12),
        closesAt: daysFromNow(2),
      },
      ...FILLER_MATCHES.map((match, index) => ({
        ...match,
        status: 'chat_open',
        createdAt: minutesAgo(index + 1),
        chatOpenedAt: minutesAgo(index + 1),
        closesAt: daysFromNow(2),
      })),
    ],
  });

  await prisma.matchMessage.createMany({
    data: [
      {
        matchId: MATCH_MIXED_ID,
        senderId: MEMBER_A_ID,
        body: 'I can do coffee, but I may need another time.',
        createdAt: minutesAgo(35),
      },
      {
        matchId: MATCH_CLEAR_ID,
        senderId: MEMBER_C_ID,
        body: 'This was fun. Want to pick a spot?',
        createdAt: minutesAgo(30),
      },
      {
        matchId: MATCH_CLEAR_ID,
        senderId: MEMBER_D_ID,
        body: 'Yes, an easy coffee would work.',
        createdAt: minutesAgo(25),
      },
      {
        matchId: MATCH_STALE_ID,
        senderId: MEMBER_A_ID,
        body: 'Would still enjoy continuing this.',
        createdAt: daysAgo(6),
      },
      {
        matchId: MATCH_SAFETY_ID,
        senderId: MEMBER_E_ID,
        body: 'I need support with what happened.',
        createdAt: minutesAgo(20),
      },
      {
        matchId: MATCH_SAFETY_ID,
        senderId: MEMBER_F_ID,
        body: 'Understood.',
        createdAt: minutesAgo(19),
      },
    ],
  });
}

async function seedOlderUrgentAction() {
  await prisma.conciergeAction.create({
    data: {
      id: OLDER_URGENT_ACTION_ID,
      targetType: 'match',
      targetId: MATCH_OLDER_URGENT_ID,
      actionType: 'safety_review',
      status: 'safety_review',
      summary: 'Older match requires an active safety follow-up.',
      createdBy: ADMIN_ID,
      assignedTo: null,
    },
  });
}

async function seedPlanLoops() {
  await prisma.datePlan.create({
    data: {
      id: PLAN_MIXED_ID,
      matchId: MATCH_MIXED_ID,
      activity: 'Coffee',
      venue: 'Fiction Coffee',
      startsAt: daysFromNow(3),
      status: 'proposed',
      updatedAt: minutesAgo(50),
    },
  });
  await prisma.datePlanResponse.create({
    data: {
      planId: PLAN_MIXED_ID,
      userId: MEMBER_A_ID,
      viewedAt: futureInteraction(),
      intent: 'need_different_time',
      respondedAt: futureInteraction(),
    },
  });
  await prisma.dateStake.create({
    data: {
      id: DATE_STAKE_MIXED_ID,
      matchId: MATCH_MIXED_ID,
      initiatorId: MEMBER_A_ID,
      counterpartId: MEMBER_B_ID,
      amountCents: 2500,
      currency: 'USD',
      status: 'pending',
      graceWindowHours: 24,
      initiatorOptIn: true,
      counterpartOptIn: false,
    },
  });

  await prisma.datePlan.create({
    data: {
      id: PLAN_SAFETY_ID,
      matchId: MATCH_SAFETY_ID,
      activity: 'Dinner',
      venue: 'Neighborhood spot',
      startsAt: daysAgo(1),
      status: 'completed',
      updatedAt: minutesAgo(80),
    },
  });
  await prisma.datePlanDayOfSignal.create({
    data: {
      planId: PLAN_SAFETY_ID,
      userId: MEMBER_E_ID,
      viewedAt: futureInteraction(),
      kind: 'report_no_show',
      signaledAt: futureInteraction(),
    },
  });
  await prisma.datePlanOutcomeResolution.create({
    data: {
      planId: PLAN_SAFETY_ID,
      userId: MEMBER_E_ID,
      viewedAt: futureInteraction(),
      intent: 'felt_unsafe',
      respondedAt: futureInteraction(),
    },
  });
  await prisma.datePlanNextStepDecision.create({
    data: {
      planId: PLAN_SAFETY_ID,
      userId: MEMBER_E_ID,
      viewedAt: futureInteraction(),
      intent: 'i_need_concierge_help',
      respondedAt: futureInteraction(),
    },
  });
}

async function seedChemistryAndSafety() {
  await prisma.matchSlate.createMany({
    data: [
      {
        userId: MEMBER_A_ID,
        generatedAt: minutesAgo(20),
        nextDropAt: daysFromNow(1),
        tier: 'paid',
        slateSize: 2,
        data: {
          ok: true,
          items: [
            {
              id: MEMBER_B_ID,
              chemistryRerank: {
                eligible: true,
                applied: true,
                state: 'applied',
                reason: 'applied',
                confidenceBucket: 'high',
                boostBand: 'medium',
              },
              rawChemistry: { vector: [0.12, 0.34, 0.56] },
              counterpartPrivateDetail: 'must-not-leak',
            },
            {
              id: MEMBER_E_ID,
              chemistryRerank: {
                eligible: false,
                applied: false,
                state: 'inactive',
                reason: 'low_signal',
                confidenceBucket: null,
                boostBand: 'none',
              },
            },
          ],
        } as any,
      },
      {
        userId: MEMBER_B_ID,
        generatedAt: minutesAgo(18),
        nextDropAt: daysFromNow(1),
        tier: 'paid',
        slateSize: 1,
        data: {
          ok: true,
          items: [
            {
              id: MEMBER_A_ID,
              chemistryRerank: {
                eligible: true,
                applied: true,
                state: 'applied',
                reason: 'applied',
                confidenceBucket: 'medium',
                boostBand: 'small',
              },
              rawMetadata: 'must-not-leak',
            },
          ],
        } as any,
      },
    ],
  });

  await prisma.report.create({
    data: {
      id: REPORT_SAFETY_ID,
      reporter: MEMBER_E_ID,
      reported: MEMBER_F_ID,
      reason: 'safety_review',
      metadata: { rawChemistry: { embedding: [0.7, 0.8, 0.9] } } as any,
      createdAt: minutesAgo(15),
    },
  });
  await prisma.moderationCase.create({
    data: {
      id: MODERATION_CASE_SAFETY_ID,
      source: 'MEMBER_REPORT',
      severity: 'HIGH',
      status: 'OPEN',
      subjectUserId: MEMBER_F_ID,
      reporterUserId: MEMBER_E_ID,
      reportId: REPORT_SAFETY_ID,
      evidenceJson: { operatorSecret: 'must-not-leak' } as any,
      metadata: { rawMetadata: 'must-not-leak' } as any,
      createdAt: minutesAgo(14),
    },
  });
}

async function workspaceFor(app: ReturnType<typeof createApp>, matchId: string, memberId: string) {
  const response = await request(app)
    .get(`/api/admin/concierge/workspace?matchId=${matchId}&memberId=${memberId}`)
    .set('Authorization', `Bearer ${adminToken()}`)
    .expect(200);

  expect(response.body?.ok).toBe(true);
  expect(response.body?.workspace?.match?.match?.matchId).toBe(matchId);
  return response.body.workspace;
}

describeDb('admin concierge workspace db integration', () => {
  const app = createApp();

  beforeAll(async () => {
    await ensureDatabaseReady();
    await cleanupConciergeWorkspaceSeed();
    await seedUsers();
    await seedExperiments();
    await seedMatches();
    await seedOlderUrgentAction();
    await seedPlanLoops();
    await seedChemistryAndSafety();
  });

  afterAll(async () => {
    await cleanupConciergeWorkspaceSeed();
  });

  it('requires authentication before reading the concierge workspace payload', async () => {
    const response = await request(app).get('/api/admin/concierge/workspace').expect(401);

    expect(response.body?.error?.code).toBe('UNAUTHORIZED');
  });

  it('rejects non-admin users before reading the concierge workspace payload', async () => {
    const response = await request(app)
      .get(`/api/admin/concierge/workspace?matchId=${MATCH_MIXED_ID}&memberId=${MEMBER_A_ID}`)
      .set('Authorization', `Bearer ${memberToken()}`)
      .expect(403);

    expect(response.body?.error).toBe('admin_forbidden');
  });

  it('includes an older open-action match and reports truthful bounded queue coverage', async () => {
    const totalCandidateMatches = await prisma.match.count();
    const workspace = await workspaceFor(app, MATCH_MIXED_ID, MEMBER_A_ID);
    const queueMatch = workspace.queue.matches.find(
      (match: { matchId: string }) => match.matchId === MATCH_OLDER_URGENT_ID,
    );

    expect(queueMatch).toEqual(
      expect.objectContaining({
        matchId: MATCH_OLDER_URGENT_ID,
        queueState: expect.objectContaining({
          bucket: 'safety_review',
          priority: 'high',
          latestAction: expect.objectContaining({ id: OLDER_URGENT_ACTION_ID }),
        }),
      }),
    );
    expect(workspace.queue.coverage).toEqual(
      expect.objectContaining({
        totalCandidateMatches,
        scannedMatches: Math.min(totalCandidateMatches, workspace.queue.coverage.scanLimit),
        returnedMatches: workspace.queue.matches.length,
        returnedMembers: workspace.queue.members.length,
        matchReturnLimit: 8,
        memberReturnLimit: 16,
      }),
    );
    expect(workspace.queue.coverage.scannedMatches).toBeGreaterThan(
      workspace.queue.coverage.returnedMatches,
    );
    expect(workspace.queue.coverage.scanTruncated).toBe(
      totalCandidateMatches > workspace.queue.coverage.scannedMatches,
    );
    expect(workspace.queue.coverage.returnTruncated).toBe(true);

    const countedQueueItems = Object.values(workspace.queue.bucketCounts).reduce(
      (sum: number, count) => sum + Number(count),
      0,
    );
    expect(countedQueueItems).toBe(
      workspace.queue.coverage.returnedMatches + workspace.queue.coverage.returnedMembers,
    );
    expectNoRawInternals(workspace);
  });

  it('returns seeded payload ingredients for the mixed chemistry and recovery case', async () => {
    const workspace = await workspaceFor(app, MATCH_MIXED_ID, MEMBER_A_ID);

    expect(workspace.experiments?.queueStrategy).toEqual(
      expect.objectContaining({
        key: 'concierge_queue_strategy_v1',
        variant: 'follow_through_priority',
        memberVisible: false,
      }),
    );
    expect(workspace.match.conversation).toEqual(
      expect.objectContaining({
        messageCount: 1,
        reciprocalExchange: false,
      }),
    );
    expect(workspace.match.plan).toEqual(
      expect.objectContaining({
        status: 'proposed',
        responseLoop: expect.objectContaining({
          status: 'needs_new_time',
          needsRecovery: true,
          needsNewTimeMemberIds: expect.arrayContaining([MEMBER_A_ID]),
        }),
      }),
    );
    expect(workspace.match.dateStake).toEqual(
      expect.objectContaining({
        status: 'pending',
        amountCents: 2500,
      }),
    );
    expect(workspace.match.followThrough).toEqual(
      expect.objectContaining({
        primaryStatus: 'plan_recovery',
        queueBucket: 'plan_recovery',
        recommendedAction: 'plan_recovery',
        safetyActive: false,
      }),
    );
    expect(workspace.match.chemistryInfluence).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          memberId: MEMBER_A_ID,
          counterpartId: MEMBER_B_ID,
          eligible: true,
          applied: true,
          reason: 'applied',
          confidenceBucket: 'high',
          boostBand: 'medium',
        }),
      ]),
    );
    expect(workspace.match.experiments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'proposal_assist_v1',
          userId: MEMBER_A_ID,
          variant: 'specific_proposal',
          memberVisible: true,
          latestOutcomeType: 'proposal_assist.responded',
        }),
        expect.objectContaining({
          key: 'chemistry_rerank_v1',
          userId: MEMBER_A_ID,
          variant: 'assist',
          memberVisible: false,
          latestOutcomeType: 'chemistry_rerank.applied',
        }),
      ]),
    );
    expectNoRawInternals(workspace);
  });

  it('returns fresh reciprocal context without chemistry for the clear-next-step case', async () => {
    const workspace = await workspaceFor(app, MATCH_CLEAR_ID, MEMBER_C_ID);

    expect(workspace.match.conversation).toEqual(
      expect.objectContaining({
        messageCount: 2,
        reciprocalExchange: true,
      }),
    );
    expect(workspace.match.chemistryInfluence).toEqual([]);
    expect(workspace.match.plan).toBeNull();
    expect(workspace.match.safety).toEqual(
      expect.objectContaining({
        pairReportCount: 0,
        openModerationCases: 0,
      }),
    );
    expect(workspace.match.followThrough).toEqual(
      expect.objectContaining({
        primaryStatus: 'plan_assist_ready',
        stalenessBucket: 'fresh',
        safetyActive: false,
      }),
    );
    expect(experimentEntry(workspace.match.experiments, 'proposal_assist_v1')).toEqual(
      expect.objectContaining({
        key: 'proposal_assist_v1',
        userId: MEMBER_C_ID,
        variant: 'control',
        memberVisible: true,
      }),
    );
    expectNoRawInternals(workspace);
  });

  it('returns stale live activity ingredients for the stale-context case', async () => {
    const workspace = await workspaceFor(app, MATCH_STALE_ID, MEMBER_A_ID);

    expect(workspace.match.conversation).toEqual(
      expect.objectContaining({
        messageCount: 1,
        reciprocalExchange: false,
      }),
    );
    expect(workspace.match.plan).toBeNull();
    expect(workspace.match.followThrough).toEqual(
      expect.objectContaining({
        primaryStatus: 'conversation_stalled',
        queueBucket: 'conversation_stalled',
        recommendedAction: 'conversation_reengagement',
        stalenessBucket: 'stale',
      }),
    );
    expect(workspace.match.queueState).toEqual(
      expect.objectContaining({
        bucket: 'conversation_stalled',
        priority: 'normal',
      }),
    );
    expectNoRawInternals(workspace);
  });

  it('returns safety-first and post-plan loop ingredients for the safety case', async () => {
    const workspace = await workspaceFor(app, MATCH_SAFETY_ID, MEMBER_E_ID);

    expect(workspace.match.safety).toEqual(
      expect.objectContaining({
        pairReportCount: 1,
        openModerationCases: 1,
      }),
    );
    expect(workspace.match.plan).toEqual(
      expect.objectContaining({
        status: 'completed',
        dayOfLoop: expect.objectContaining({
          noShowReportedMemberIds: expect.arrayContaining([MEMBER_E_ID]),
          needsRecovery: true,
        }),
        outcomeLoop: expect.objectContaining({
          unsafeMemberIds: expect.arrayContaining([MEMBER_E_ID]),
          needsSafetyFollowUp: true,
        }),
        nextStepLoop: expect.objectContaining({
          conciergeHelpMemberIds: expect.arrayContaining([MEMBER_E_ID]),
          recommendsConciergeIntervention: true,
        }),
      }),
    );
    expect(workspace.match.followThrough).toEqual(
      expect.objectContaining({
        primaryStatus: 'safety_follow_up',
        queueBucket: 'safety_follow_up',
        attentionLevel: 'high',
        recommendedAction: 'safety_review',
        safetyActive: true,
      }),
    );
    expect(workspace.match.queueState).toEqual(
      expect.objectContaining({
        bucket: 'safety_follow_up',
        priority: 'high',
      }),
    );
    expectNoRawInternals(workspace);
  });
});
