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

const ADMIN_ID = '51000000-0000-0000-0000-000000000001';
const MEMBER_A_ID = '51000000-0000-0000-0000-000000000002';
const MEMBER_B_ID = '51000000-0000-0000-0000-000000000003';
const MEMBER_C_ID = '51000000-0000-0000-0000-000000000004';

const JOURNEY_READOUT_EXPERIMENT_KEYS = [
  'warm_intro_guidance_v1',
  'conversation_reengagement_v1',
  'concierge_queue_strategy_v1',
];

async function cleanupJourneyReadoutSeed() {
  await prisma.experimentOutcome.deleteMany({
    where: { experiment: { key: { in: JOURNEY_READOUT_EXPERIMENT_KEYS } } },
  });
  await prisma.experimentExposure.deleteMany({
    where: { experiment: { key: { in: JOURNEY_READOUT_EXPERIMENT_KEYS } } },
  });
  await prisma.experimentAssignment.deleteMany({
    where: { experiment: { key: { in: JOURNEY_READOUT_EXPERIMENT_KEYS } } },
  });
  await prisma.experiment.deleteMany({
    where: { key: { in: JOURNEY_READOUT_EXPERIMENT_KEYS } },
  });
  await prisma.user.deleteMany({
    where: { id: { in: [ADMIN_ID, MEMBER_A_ID, MEMBER_B_ID, MEMBER_C_ID] } },
  });
}

function adminToken() {
  return jwt.sign({ sub: ADMIN_ID, roles: ['admin'] }, JWT_SECRET);
}

function memberToken() {
  return jwt.sign({ sub: MEMBER_A_ID }, JWT_SECRET);
}

function readoutItem(items: Array<{ key: string }>, key: string) {
  return items.find((item) => item.key === key);
}

async function seedUser(id: string, email: string) {
  await prisma.$executeRawUnsafe(
    `
      INSERT INTO users (id, email, phone_verified, selfie_status, plan_status)
      VALUES ($1::uuid, $2, true, 'approved', 'active_paid')
      ON CONFLICT (id) DO UPDATE SET
        email = EXCLUDED.email,
        phone_verified = EXCLUDED.phone_verified,
        selfie_status = EXCLUDED.selfie_status,
        plan_status = EXCLUDED.plan_status
    `,
    id,
    email,
  );
}

describeDb('admin journey experiment readout db integration', () => {
  const app = createApp();

  beforeAll(async () => {
    await ensureDatabaseReady();
    await cleanupJourneyReadoutSeed();

    await seedUser(ADMIN_ID, 'admin-journey-readout@example.com');
    await seedUser(MEMBER_A_ID, 'journey-readout-a@example.com');
    await seedUser(MEMBER_B_ID, 'journey-readout-b@example.com');
    await seedUser(MEMBER_C_ID, 'journey-readout-c@example.com');

    const now = new Date('2026-04-21T12:00:00.000Z');
    const warmIntro = await prisma.experiment.create({
      data: {
        key: 'warm_intro_guidance_v1',
        description: 'DB integration seed for journey experiment readout',
        active: true,
        startAt: new Date('2026-04-01T00:00:00.000Z'),
        allocation: [
          { variant: 'control', weight: 50 },
          { variant: 'affirming_bridge', weight: 50 },
        ] as any,
      },
      select: { id: true },
    });
    const queueStrategy = await prisma.experiment.create({
      data: {
        key: 'concierge_queue_strategy_v1',
        description: 'DB integration seed for journey experiment readout',
        active: true,
        startAt: new Date('2026-04-01T00:00:00.000Z'),
        allocation: [
          { variant: 'control', weight: 50 },
          { variant: 'follow_through_priority', weight: 50 },
        ] as any,
      },
      select: { id: true },
    });
    await prisma.experiment.create({
      data: {
        key: 'conversation_reengagement_v1',
        description: 'Inactive DB integration seed for journey experiment readout',
        active: false,
        startAt: new Date('2026-04-01T00:00:00.000Z'),
        allocation: [
          { variant: 'control', weight: 100 },
          { variant: 'gentle_reconnect', weight: 0 },
        ] as any,
      },
    });

    await prisma.experimentAssignment.createMany({
      data: [
        {
          experimentId: warmIntro.id,
          userId: MEMBER_A_ID,
          variant: 'affirming_bridge',
          reason: 'db_integration_seed',
          assignedAt: new Date(now.getTime() - 5 * 60 * 1000),
        },
        {
          experimentId: warmIntro.id,
          userId: MEMBER_B_ID,
          variant: 'control',
          reason: 'db_integration_seed',
          assignedAt: new Date(now.getTime() - 4 * 60 * 1000),
        },
        {
          experimentId: queueStrategy.id,
          userId: MEMBER_A_ID,
          variant: 'follow_through_priority',
          reason: 'db_integration_seed',
          assignedAt: new Date(now.getTime() - 3 * 60 * 1000),
        },
        {
          experimentId: queueStrategy.id,
          userId: MEMBER_C_ID,
          variant: 'control',
          reason: 'db_integration_seed',
          assignedAt: new Date(now.getTime() - 2 * 60 * 1000),
        },
      ],
    });

    await prisma.experimentExposure.createMany({
      data: [
        {
          experimentId: warmIntro.id,
          userId: MEMBER_B_ID,
          variant: 'control',
          surface: 'intro_guidance.exposed:dashboard_overview_warm_intro:older-dedupe-key',
          createdAt: new Date(now.getTime() - 3 * 60 * 1000),
        },
        {
          experimentId: warmIntro.id,
          userId: MEMBER_A_ID,
          variant: 'affirming_bridge',
          surface: 'intro_guidance.exposed:dashboard_matches_warm_intro:latest-dedupe-key',
          createdAt: new Date(now.getTime() - 60 * 1000),
        },
        {
          experimentId: queueStrategy.id,
          userId: MEMBER_A_ID,
          variant: 'follow_through_priority',
          surface: 'concierge_queue_strategy.exposed:internal_shadow_queue:operator-secret',
          createdAt: new Date(now.getTime() - 30 * 1000),
        },
      ],
    });

    await prisma.experimentOutcome.createMany({
      data: [
        {
          experimentId: warmIntro.id,
          userId: MEMBER_B_ID,
          variant: 'control',
          type: 'intro_guidance.viewed',
          meta: {
            userId: MEMBER_B_ID,
            rawChemistry: { vector: [0.1, 0.2, 0.3] },
            counterpartPrivateDetail: 'must-not-leak',
          } as any,
          createdAt: new Date(now.getTime() - 2 * 60 * 1000),
        },
        {
          experimentId: warmIntro.id,
          userId: MEMBER_A_ID,
          variant: 'affirming_bridge',
          type: 'intro_guidance.chat_started',
          meta: {
            embedding: [0.4, 0.5, 0.6],
            operatorSecret: 'latest-outcome-secret',
          } as any,
          createdAt: now,
        },
        {
          experimentId: queueStrategy.id,
          userId: MEMBER_A_ID,
          variant: 'follow_through_priority',
          type: 'concierge_queue_strategy.action_saved',
          meta: {
            rawMetadata: 'do-not-return',
          } as any,
          createdAt: new Date(now.getTime() - 15 * 1000),
        },
      ],
    });
  });

  afterAll(async () => {
    await cleanupJourneyReadoutSeed();
  });

  it('requires authentication before reading persisted journey experiment data', async () => {
    const response = await request(app).get('/api/admin/experiments/journey/readout').expect(401);

    expect(response.body?.error?.code).toBe('UNAUTHORIZED');
  });

  it('rejects non-admin users before reading persisted journey experiment data', async () => {
    const response = await request(app)
      .get('/api/admin/experiments/journey/readout')
      .set('Authorization', `Bearer ${memberToken()}`)
      .expect(403);

    expect(response.body?.error).toBe('admin_forbidden');
  });

  it('aggregates a safe journey experiment readout from persisted rows', async () => {
    const response = await request(app)
      .get('/api/admin/experiments/journey/readout')
      .set('Authorization', `Bearer ${adminToken()}`)
      .expect(200);

    expect(response.body?.ok).toBe(true);
    expect(response.body?.item).toEqual(
      expect.objectContaining({
        featureEnabled: true,
        totals: expect.objectContaining({
          experiments: 5,
          active: 2,
          assignments: 4,
          exposures: 3,
          outcomes: 3,
        }),
      }),
    );

    const items = response.body?.item?.items ?? [];
    const warmIntro = readoutItem(items, 'warm_intro_guidance_v1') as any;
    const queueStrategy = readoutItem(items, 'concierge_queue_strategy_v1') as any;
    const inactiveConversation = readoutItem(items, 'conversation_reengagement_v1') as any;

    expect(warmIntro).toEqual(
      expect.objectContaining({
        active: true,
        latestExposure: expect.objectContaining({
          variant: 'affirming_bridge',
          surface: 'dashboard_matches_warm_intro',
        }),
        latestOutcome: expect.objectContaining({
          variant: 'affirming_bridge',
          type: 'intro_guidance.chat_started',
        }),
        totals: expect.objectContaining({
          assignments: 2,
          exposures: 2,
          outcomes: 2,
        }),
      }),
    );
    expect(warmIntro.variants).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          variant: 'affirming_bridge',
          assignments: 1,
          exposures: 1,
          outcomes: expect.arrayContaining([
            expect.objectContaining({ type: 'intro_guidance.chat_started', count: 1 }),
          ]),
        }),
        expect.objectContaining({
          variant: 'control',
          assignments: 1,
          exposures: 1,
          outcomes: expect.arrayContaining([
            expect.objectContaining({ type: 'intro_guidance.viewed', count: 1 }),
          ]),
        }),
      ]),
    );

    expect(queueStrategy).toEqual(
      expect.objectContaining({
        active: true,
        memberVisible: false,
        latestExposure: expect.objectContaining({
          variant: 'follow_through_priority',
          surface: 'other',
        }),
        latestOutcome: expect.objectContaining({
          variant: 'follow_through_priority',
          type: 'concierge_queue_strategy.action_saved',
        }),
        totals: expect.objectContaining({
          assignments: 2,
          exposures: 1,
          outcomes: 1,
        }),
      }),
    );
    expect(queueStrategy.variants).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          variant: 'follow_through_priority',
          assignments: 1,
          exposures: 1,
          outcomes: expect.arrayContaining([
            expect.objectContaining({
              type: 'concierge_queue_strategy.action_saved',
              count: 1,
            }),
          ]),
        }),
      ]),
    );

    expect(inactiveConversation).toEqual(
      expect.objectContaining({
        active: false,
        totals: expect.objectContaining({
          assignments: 0,
          exposures: 0,
          outcomes: 0,
        }),
        latestExposure: null,
        latestOutcome: null,
      }),
    );

    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toContain(MEMBER_A_ID);
    expect(serialized).not.toContain(MEMBER_B_ID);
    expect(serialized).not.toContain(MEMBER_C_ID);
    expect(serialized).not.toMatch(
      /rawChemistry|rawMetadata|embedding|vector|counterpartPrivateDetail|operatorSecret|secret/i,
    );
  });
});
