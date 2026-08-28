import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { buildJourneyExperimentReadoutMock } = vi.hoisted(() => ({
  buildJourneyExperimentReadoutMock: vi.fn(),
}));

vi.mock('../services/journeyExperimentReadout', () => ({
  buildJourneyExperimentReadout: buildJourneyExperimentReadoutMock,
}));

import { authMiddleware } from '../middleware/auth';
import { prisma } from '../db/prisma';
import { errorHandler } from '../middleware/errors';
import { adminRouter } from './admin';

const JWT_SECRET = 'test-jwt-secret';
const ADMIN_ID = '50000000-0000-0000-0000-000000000001';
const MEMBER_ID = '50000000-0000-0000-0000-000000000002';
const userFindUniqueMock = vi.spyOn(prisma.user, 'findUnique');

process.env.JWT_SECRET = JWT_SECRET;

function createAdminRouteApp() {
  const app = express();
  app.use('/api/admin', authMiddleware(), adminRouter);
  app.use(errorHandler({ error: vi.fn() }));
  return app;
}

function tokenFor(userId: string, roles: string[] = []) {
  return jwt.sign({ sub: userId, roles }, JWT_SECRET);
}

const populatedReadout = {
  generatedAt: '2026-04-21T12:00:00.000Z',
  featureEnabled: true,
  totals: {
    experiments: 5,
    active: 4,
    assignments: 28,
    exposures: 19,
    outcomes: 8,
  },
  items: [
    {
      key: 'warm_intro_guidance_v1',
      active: true,
      memberVisible: true,
      assignmentUnit: 'user',
      exposureEvent: 'intro_guidance.exposed',
      exposureSurfaces: [
        'dashboard_overview_warm_intro',
        'dashboard_matches_warm_intro',
        'dashboard_messages_warm_intro',
      ],
      outcomeTypes: [
        'intro_guidance.viewed',
        'intro_guidance.responded',
        'intro_guidance.chat_started',
      ],
      experiment: {
        id: 'experiment-warm',
        key: 'warm_intro_guidance_v1',
        active: true,
        startAt: '2026-04-01T00:00:00.000Z',
        endAt: null,
        variants: ['control', 'affirming_bridge', 'direct_open'],
      },
      variants: [
        {
          variant: 'control',
          copyFamily: 'balanced',
          assignments: 4,
          exposures: 3,
          outcomes: [
            { type: 'intro_guidance.viewed', count: 2 },
            { type: 'intro_guidance.responded', count: 1 },
            { type: 'intro_guidance.chat_started', count: 1 },
          ],
        },
        {
          variant: 'affirming_bridge',
          copyFamily: 'affirming',
          assignments: 5,
          exposures: 4,
          outcomes: [
            { type: 'intro_guidance.viewed', count: 2 },
            { type: 'intro_guidance.responded', count: 1 },
            { type: 'intro_guidance.chat_started', count: 1 },
          ],
        },
      ],
      latestExposure: {
        variant: 'affirming_bridge',
        surface: 'dashboard_matches_warm_intro',
        createdAt: '2026-04-21T11:00:00.000Z',
      },
      latestOutcome: {
        variant: 'affirming_bridge',
        type: 'intro_guidance.chat_started',
        createdAt: '2026-04-21T11:30:00.000Z',
      },
      totals: {
        assignments: 9,
        exposures: 7,
        outcomes: 8,
      },
    },
    {
      key: 'concierge_queue_strategy_v1',
      active: true,
      memberVisible: false,
      assignmentUnit: 'user',
      exposureEvent: 'concierge_queue_strategy.exposed',
      exposureSurfaces: ['admin_concierge_workspace'],
      outcomeTypes: [
        'concierge_queue_strategy.action_saved',
        'concierge_queue_strategy.action_claimed',
        'concierge_queue_strategy.action_completed',
      ],
      experiment: {
        id: 'experiment-queue',
        key: 'concierge_queue_strategy_v1',
        active: true,
        startAt: '2026-04-01T00:00:00.000Z',
        endAt: null,
        variants: ['control', 'intro_conversion_priority', 'follow_through_priority'],
      },
      variants: [
        {
          variant: 'follow_through_priority',
          copyFamily: 'follow_through',
          assignments: 3,
          exposures: 3,
          outcomes: [{ type: 'concierge_queue_strategy.action_saved', count: 1 }],
        },
      ],
      latestExposure: {
        variant: 'follow_through_priority',
        surface: 'admin_concierge_workspace',
        createdAt: '2026-04-21T11:00:00.000Z',
      },
      latestOutcome: {
        variant: 'follow_through_priority',
        type: 'concierge_queue_strategy.action_saved',
        createdAt: '2026-04-21T11:30:00.000Z',
      },
      totals: {
        assignments: 3,
        exposures: 3,
        outcomes: 1,
      },
    },
  ],
};

const emptyReadout = {
  generatedAt: '2026-04-21T12:00:00.000Z',
  featureEnabled: false,
  totals: {
    experiments: 5,
    active: 0,
    assignments: 0,
    exposures: 0,
    outcomes: 0,
  },
  items: [
    {
      key: 'warm_intro_guidance_v1',
      active: false,
      memberVisible: true,
      assignmentUnit: 'user',
      exposureEvent: 'intro_guidance.exposed',
      exposureSurfaces: [],
      outcomeTypes: [],
      experiment: null,
      variants: [],
      latestExposure: null,
      latestOutcome: null,
      totals: {
        assignments: 0,
        exposures: 0,
        outcomes: 0,
      },
    },
  ],
};

describe('admin journey experiment readout route', () => {
  const app = createAdminRouteApp();
  const adminToken = tokenFor(ADMIN_ID, ['admin']);
  const memberToken = tokenFor(MEMBER_ID);

  beforeEach(() => {
    buildJourneyExperimentReadoutMock.mockReset();
    userFindUniqueMock.mockReset().mockImplementation((async (args: any) => ({
      id: args.where.id,
    })) as any);
  });

  it('requires authentication before exposing experiment readouts', async () => {
    const response = await request(app).get('/api/admin/experiments/journey/readout').expect(401);

    expect(response.body?.error?.code).toBe('UNAUTHORIZED');
    expect(buildJourneyExperimentReadoutMock).not.toHaveBeenCalled();
  });

  it('rejects non-admin users before calling the readout service', async () => {
    const response = await request(app)
      .get('/api/admin/experiments/journey/readout')
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(403);

    expect(response.body?.error).toBe('admin_forbidden');
    expect(buildJourneyExperimentReadoutMock).not.toHaveBeenCalled();
  });

  it('returns the operator-only journey experiment readout shape for admins', async () => {
    buildJourneyExperimentReadoutMock.mockResolvedValue(populatedReadout);

    const response = await request(app)
      .get('/api/admin/experiments/journey/readout')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(buildJourneyExperimentReadoutMock).toHaveBeenCalledTimes(1);
    expect(response.body?.ok).toBe(true);
    expect(response.body?.item).toEqual(
      expect.objectContaining({
        featureEnabled: true,
        totals: expect.objectContaining({
          experiments: 5,
          active: 4,
          assignments: 28,
          exposures: 19,
          outcomes: 8,
        }),
        items: expect.arrayContaining([
          expect.objectContaining({
            key: 'warm_intro_guidance_v1',
            active: true,
            memberVisible: true,
            latestExposure: expect.objectContaining({
              surface: 'dashboard_matches_warm_intro',
            }),
            latestOutcome: expect.objectContaining({
              type: 'intro_guidance.chat_started',
            }),
          }),
          expect.objectContaining({
            key: 'concierge_queue_strategy_v1',
            active: true,
            memberVisible: false,
            variants: expect.arrayContaining([
              expect.objectContaining({
                variant: 'follow_through_priority',
                assignments: 3,
                exposures: 3,
              }),
            ]),
          }),
        ]),
      }),
    );
    expect(JSON.stringify(response.body)).not.toMatch(
      /embedding|vector|chemistryScore|rawChemistry|userId|meta/i,
    );
  });

  it('returns a safe empty state when experiment telemetry is unavailable', async () => {
    buildJourneyExperimentReadoutMock.mockResolvedValue(emptyReadout);

    const response = await request(app)
      .get('/api/admin/experiments/journey/readout')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(response.body?.ok).toBe(true);
    expect(response.body?.item?.featureEnabled).toBe(false);
    expect(response.body?.item?.totals).toEqual(
      expect.objectContaining({
        active: 0,
        assignments: 0,
        exposures: 0,
        outcomes: 0,
      }),
    );
    expect(response.body?.item?.items?.[0]).toEqual(
      expect.objectContaining({
        key: 'warm_intro_guidance_v1',
        active: false,
        experiment: null,
        latestExposure: null,
        latestOutcome: null,
      }),
    );
  });
});
