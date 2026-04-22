import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { createApp } from '../app';
import { prisma } from '../db/prisma';
import { describeDb } from '../testUtils/describeDb';
import { ensureDatabaseReady } from '../testUtils/ensureDatabaseReady';

const JWT_SECRET = 'test-jwt-secret';
process.env.JWT_SECRET = JWT_SECRET;
process.env.FEATURE_CHEMISTRY_V2_MATCH_RERANKING_ENABLED = '1';

const ADMIN_ID = '52000000-0000-0000-0000-000000000001';
const MEMBER_A_ID = '52000000-0000-0000-0000-000000000002';
const MEMBER_B_ID = '52000000-0000-0000-0000-000000000003';
const MEMBER_C_ID = '52000000-0000-0000-0000-000000000004';
const MEMBER_D_ID = '52000000-0000-0000-0000-000000000005';

const CHEMISTRY_EXPERIMENT_KEY = 'chemistry_rerank_v1';
const TEST_USER_IDS = [ADMIN_ID, MEMBER_A_ID, MEMBER_B_ID, MEMBER_C_ID, MEMBER_D_ID];

async function cleanupChemistryEvaluationSeed() {
  await prisma.matchSlate.deleteMany({
    where: { userId: { in: TEST_USER_IDS } },
  });
  await prisma.experimentOutcome.deleteMany({
    where: { experiment: { key: CHEMISTRY_EXPERIMENT_KEY } },
  });
  await prisma.experimentExposure.deleteMany({
    where: { experiment: { key: CHEMISTRY_EXPERIMENT_KEY } },
  });
  await prisma.experimentAssignment.deleteMany({
    where: { experiment: { key: CHEMISTRY_EXPERIMENT_KEY } },
  });
  await prisma.experiment.deleteMany({
    where: { key: CHEMISTRY_EXPERIMENT_KEY },
  });
  await prisma.user.deleteMany({
    where: { id: { in: TEST_USER_IDS } },
  });
}

function adminToken() {
  return jwt.sign({ sub: ADMIN_ID, roles: ['admin'] }, JWT_SECRET);
}

function memberToken() {
  return jwt.sign({ sub: MEMBER_A_ID }, JWT_SECRET);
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

function breakdownEntry<T extends { key: string }>(entries: T[], key: string) {
  return entries.find((entry) => entry.key === key);
}

function variantEntry<T extends { variant: string }>(entries: T[], variant: string) {
  return entries.find((entry) => entry.variant === variant);
}

describeDb('admin chemistry rerank evaluation db integration', () => {
  const app = createApp();

  beforeAll(async () => {
    await ensureDatabaseReady();
    await cleanupChemistryEvaluationSeed();

    await seedUser(ADMIN_ID, 'admin-chemistry-evaluation@example.com');
    await seedUser(MEMBER_A_ID, 'chemistry-evaluation-a@example.com');
    await seedUser(MEMBER_B_ID, 'chemistry-evaluation-b@example.com');
    await seedUser(MEMBER_C_ID, 'chemistry-evaluation-c@example.com');
    await seedUser(MEMBER_D_ID, 'chemistry-evaluation-d@example.com');

    const now = new Date('2026-04-21T12:00:00.000Z');
    const experiment = await prisma.experiment.create({
      data: {
        key: CHEMISTRY_EXPERIMENT_KEY,
        description: 'DB integration seed for chemistry rerank evaluation',
        active: true,
        startAt: new Date('2026-04-01T00:00:00.000Z'),
        allocation: [
          { variant: 'control', weight: 50 },
          { variant: 'assist', weight: 50 },
        ] as any,
      },
      select: { id: true },
    });

    await prisma.experimentAssignment.createMany({
      data: [
        {
          experimentId: experiment.id,
          userId: MEMBER_A_ID,
          variant: 'assist',
          reason: 'db_integration_seed',
          assignedAt: new Date(now.getTime() - 5 * 60 * 1000),
        },
        {
          experimentId: experiment.id,
          userId: MEMBER_B_ID,
          variant: 'assist',
          reason: 'db_integration_seed',
          assignedAt: new Date(now.getTime() - 4 * 60 * 1000),
        },
        {
          experimentId: experiment.id,
          userId: MEMBER_C_ID,
          variant: 'control',
          reason: 'db_integration_seed',
          assignedAt: new Date(now.getTime() - 3 * 60 * 1000),
        },
      ],
    });

    await prisma.experimentExposure.createMany({
      data: [
        {
          experimentId: experiment.id,
          userId: MEMBER_A_ID,
          variant: 'assist',
          surface: 'matches_curated_slate',
          createdAt: new Date(now.getTime() - 5 * 60 * 1000),
        },
        {
          experimentId: experiment.id,
          userId: MEMBER_B_ID,
          variant: 'assist',
          surface: 'matches_curated_slate:operator-secret',
          createdAt: new Date(now.getTime() - 4 * 60 * 1000),
        },
        {
          experimentId: experiment.id,
          userId: MEMBER_C_ID,
          variant: 'control',
          surface: 'matches_curated_slate',
          createdAt: new Date(now.getTime() - 3 * 60 * 1000),
        },
      ],
    });

    await prisma.experimentOutcome.createMany({
      data: [
        {
          experimentId: experiment.id,
          userId: MEMBER_A_ID,
          variant: 'assist',
          type: 'chemistry_rerank.applied',
          meta: {
            userId: MEMBER_A_ID,
            rawChemistry: { vector: [0.1, 0.2, 0.3] },
            counterpartPrivateDetail: 'must-not-leak',
          } as any,
          createdAt: new Date(now.getTime() - 4 * 60 * 1000),
        },
        {
          experimentId: experiment.id,
          userId: MEMBER_B_ID,
          variant: 'assist',
          type: 'chemistry_rerank.chat_started',
          meta: {
            embedding: [0.4, 0.5, 0.6],
            operatorSecret: 'latest-outcome-secret',
          } as any,
          createdAt: new Date(now.getTime() - 3 * 60 * 1000),
        },
        {
          experimentId: experiment.id,
          userId: MEMBER_B_ID,
          variant: 'assist',
          type: 'chemistry_rerank.plan_confirmed',
          meta: {
            rawMetadata: 'do-not-return',
          } as any,
          createdAt: new Date(now.getTime() - 2 * 60 * 1000),
        },
        {
          experimentId: experiment.id,
          userId: MEMBER_C_ID,
          variant: 'control',
          type: 'chemistry_rerank.match_opened',
          meta: {
            rawChemistry: { vector: [0.7, 0.8, 0.9] },
          } as any,
          createdAt: new Date(now.getTime() - 60 * 1000),
        },
      ],
    });

    await prisma.matchSlate.createMany({
      data: [
        {
          userId: MEMBER_A_ID,
          generatedAt: new Date(now.getTime() - 2 * 60 * 1000),
          nextDropAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
          tier: 'paid',
          slateSize: 3,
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
                rawChemistry: {
                  vector: [0.11, 0.22, 0.33],
                },
                counterpartPrivateDetail: 'not-for-route',
              },
              {
                id: MEMBER_C_ID,
                chemistryRerank: {
                  eligible: true,
                  applied: false,
                  state: 'eligible',
                  reason: 'control',
                  confidenceBucket: null,
                  boostBand: 'none',
                },
              },
              {
                id: MEMBER_D_ID,
                rawChemistry: {
                  embedding: [0.44, 0.55, 0.66],
                },
              },
            ],
          } as any,
        },
        {
          userId: MEMBER_B_ID,
          generatedAt: new Date(now.getTime() - 60 * 1000),
          nextDropAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
          tier: 'paid',
          slateSize: 2,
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
              {
                id: MEMBER_D_ID,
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
      ],
    });
  });

  afterAll(async () => {
    await cleanupChemistryEvaluationSeed();
  });

  it('requires authentication before reading persisted chemistry evaluation data', async () => {
    const response = await request(app)
      .get('/api/admin/experiments/chemistry-rerank/evaluation')
      .expect(401);

    expect(response.body?.error?.code).toBe('UNAUTHORIZED');
  });

  it('rejects non-admin users before reading persisted chemistry evaluation data', async () => {
    const response = await request(app)
      .get('/api/admin/experiments/chemistry-rerank/evaluation')
      .set('Authorization', `Bearer ${memberToken()}`)
      .expect(403);

    expect(response.body?.error).toBe('admin_forbidden');
  });

  it('aggregates a safe chemistry evaluation from persisted experiment and slate rows', async () => {
    const response = await request(app)
      .get('/api/admin/experiments/chemistry-rerank/evaluation')
      .set('Authorization', `Bearer ${adminToken()}`)
      .expect(200);

    expect(response.body?.ok).toBe(true);
    expect(response.body?.item).toEqual(
      expect.objectContaining({
        key: CHEMISTRY_EXPERIMENT_KEY,
        featureEnabled: true,
        experiment: expect.objectContaining({
          key: CHEMISTRY_EXPERIMENT_KEY,
          active: true,
          variants: ['control', 'assist'],
        }),
        tuning: expect.objectContaining({
          topWindowSize: expect.any(Number),
          scoreDeltaWindow: expect.any(Number),
          staleAfterDays: expect.any(Number),
          minConfidenceForRerank: expect.any(Number),
          highConfidenceThreshold: expect.any(Number),
          smallBoost: expect.any(Number),
          mediumBoost: expect.any(Number),
        }),
        slateSummary: expect.objectContaining({
          totalSlates: 2,
          totalCandidates: 5,
          summarizedCandidates: 4,
          missingCandidateSummaries: 1,
          eligible: 3,
          applied: 2,
          suppressed: 1,
          inactive: 1,
          applicationRateWithinEligible: 66.67,
        }),
      }),
    );

    const slateSummary = response.body.item.slateSummary;
    expect(breakdownEntry(slateSummary.states, 'applied')).toEqual(
      expect.objectContaining({ count: 2 }),
    );
    expect(breakdownEntry(slateSummary.states, 'eligible')).toEqual(
      expect.objectContaining({ count: 1 }),
    );
    expect(breakdownEntry(slateSummary.states, 'inactive')).toEqual(
      expect.objectContaining({ count: 1 }),
    );
    expect(breakdownEntry(slateSummary.reasons, 'applied')).toEqual(
      expect.objectContaining({ count: 2 }),
    );
    expect(breakdownEntry(slateSummary.reasons, 'control')).toEqual(
      expect.objectContaining({ count: 1 }),
    );
    expect(breakdownEntry(slateSummary.reasons, 'low_signal')).toEqual(
      expect.objectContaining({ count: 1 }),
    );
    expect(breakdownEntry(slateSummary.confidenceBuckets, 'high')).toEqual(
      expect.objectContaining({ count: 1 }),
    );
    expect(breakdownEntry(slateSummary.confidenceBuckets, 'medium')).toEqual(
      expect.objectContaining({ count: 1 }),
    );
    expect(breakdownEntry(slateSummary.confidenceBuckets, 'not_surfaced')).toEqual(
      expect.objectContaining({ count: 2 }),
    );
    expect(breakdownEntry(slateSummary.boostBands, 'medium')).toEqual(
      expect.objectContaining({ count: 1 }),
    );
    expect(breakdownEntry(slateSummary.boostBands, 'small')).toEqual(
      expect.objectContaining({ count: 1 }),
    );
    expect(breakdownEntry(slateSummary.boostBands, 'none')).toEqual(
      expect.objectContaining({ count: 2 }),
    );

    const control = variantEntry(response.body.item.variants, 'control') as any;
    const assist = variantEntry(response.body.item.variants, 'assist') as any;
    expect(control).toEqual(
      expect.objectContaining({
        assignments: 1,
        exposures: 1,
        outcomes: expect.arrayContaining([
          expect.objectContaining({ type: 'chemistry_rerank.match_opened', count: 1 }),
        ]),
      }),
    );
    expect(assist).toEqual(
      expect.objectContaining({
        assignments: 2,
        exposures: 2,
        outcomes: expect.arrayContaining([
          expect.objectContaining({ type: 'chemistry_rerank.applied', count: 1 }),
          expect.objectContaining({ type: 'chemistry_rerank.chat_started', count: 1 }),
          expect.objectContaining({ type: 'chemistry_rerank.plan_confirmed', count: 1 }),
        ]),
      }),
    );

    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toContain(MEMBER_A_ID);
    expect(serialized).not.toContain(MEMBER_B_ID);
    expect(serialized).not.toContain(MEMBER_C_ID);
    expect(serialized).not.toContain(MEMBER_D_ID);
    expect(serialized).not.toMatch(
      /rawChemistry|rawMetadata|embedding|vector|counterpartPrivateDetail|operatorSecret|secret/i,
    );
  });
});
