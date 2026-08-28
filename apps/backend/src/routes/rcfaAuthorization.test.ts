import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { prisma } from '../db/prisma';
import { errorHandler } from '../middleware/errors';
import {
  router,
  toClientResultSummary,
  toClientSessionSummary,
  toClientValiditySummary,
} from './rcfa';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';

const matchFindFirstMock = vi.spyOn(prisma.match, 'findFirst');
const resultFindFirstMock = vi.spyOn(prisma.rcfaAssessmentResult, 'findFirst');

const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  req.user = { id: USER_ID };
  next();
});
app.use('/v1/rcfa', router);
app.use(errorHandler({ error: vi.fn() }));

describe('RCFA compatibility authorization', () => {
  beforeEach(() => {
    matchFindFirstMock.mockReset();
    resultFindFirstMock.mockReset();
  });

  it('does not expose assessment compatibility outside an existing match', async () => {
    matchFindFirstMock.mockResolvedValue(null);

    const response = await request(app)
      .get('/v1/rcfa/compatibility')
      .query({ otherUserId: OTHER_ID })
      .expect(404);

    expect(response.body.error.details.reason).toBe('match_not_found');
    expect(resultFindFirstMock).not.toHaveBeenCalled();
  });

  it('returns only the user-safe compatibility vector for matched members', async () => {
    matchFindFirstMock.mockResolvedValue({ id: 'match-1' } as any);
    resultFindFirstMock.mockImplementation(
      ((args: any) =>
        Promise.resolve({
          constructScores: { AG: { score: args.where.userId === USER_ID ? 4 : 3.8 } },
          preferenceProfile: { relationship_goal: 'Committed relationship' },
          validityReport: {
            dataQualityScore: 95,
            interpretability: 'INTERPRETABLE',
            flags: [],
          },
        })) as any,
    );

    const response = await request(app)
      .get('/v1/rcfa/compatibility')
      .query({ otherUserId: OTHER_ID })
      .expect(200);

    expect(response.body.compatibility.vector).toHaveLength(9);
    expect(response.body.compatibility).not.toHaveProperty('rankValue');
    expect(response.body.compatibility).not.toHaveProperty('eligibleForRanking');
    expect(matchFindFirstMock).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: { in: ['chat_pending', 'chat_open'] } }),
    }));
  });

  it('does not expose compatibility from a closed match', async () => {
    matchFindFirstMock.mockResolvedValue(null);

    await request(app)
      .get('/v1/rcfa/compatibility')
      .query({ otherUserId: OTHER_ID })
      .expect(404);

    expect(matchFindFirstMock).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: { in: ['chat_pending', 'chat_open'] } }),
    }));
    expect(resultFindFirstMock).not.toHaveBeenCalled();
  });

  it('returns only a neutral recheck signal for non-interpretable results', async () => {
    matchFindFirstMock.mockResolvedValue({ id: 'match-1' } as any);
    resultFindFirstMock.mockImplementation(
      ((args: any) => Promise.resolve({
        constructScores: { AG: { score: 4 } },
        preferenceProfile: { kids_preference: args.where.userId === USER_ID ? 'I want kids' : 'I don’t want kids' },
        validityReport: {
          dataQualityScore: 20,
          interpretability: args.where.userId === USER_ID ? 'INTERPRETABLE' : 'NOT_INTERPRETABLE',
          flags: [],
        },
      })) as any,
    );

    const response = await request(app)
      .get('/v1/rcfa/compatibility')
      .query({ otherUserId: OTHER_ID })
      .expect(200);

    expect(response.body).toEqual({ ok: true, compatibility: null, recheckSuggested: true });
    expect(JSON.stringify(response.body)).not.toContain('Kids preference mismatch');
  });
});

describe('RCFA participant-safe response views', () => {
  const rawResult = {
    form: 'QUICK',
    completedAt: new Date('2026-08-27T12:00:00Z'),
    interpretability: 'CAUTION',
    useStatus: 'CAUTION',
    dataQualityScore: 72,
    normStatus: 'PRE_CALIBRATION',
    constructScores: { attachment_anxiety: { score: 4.2 } },
    preferenceProfile: { wants_kids: 'yes' },
    validityReport: {
      flags: [{ id: 'attention_failed', itemIds: ['Q045'] }],
      attentionFailed: ['Q045'],
      inconsistencyPairs: [{ a: 'Q003', b: 'Q031' }],
    },
    profileSummary: { constructs: [], interpretability: 'CAUTION', dataQualityScore: 72 },
  };

  it('omits scoring keys and validity item identifiers from completed results', () => {
    const result = toClientResultSummary(rawResult);
    const validity = toClientValiditySummary(rawResult);

    expect(result).not.toHaveProperty('constructScores');
    expect(result).not.toHaveProperty('preferenceProfile');
    expect(result).not.toHaveProperty('validityReport');
    expect(validity).toEqual({
      interpretability: 'CAUTION',
      dataQualityScore: 72,
      recheckSuggested: true,
    });
    expect(JSON.stringify(validity)).not.toContain('Q045');
  });

  it('omits session randomization and response timing internals', () => {
    const session = toClientSessionSummary({
      id: 'session-1',
      userId: USER_ID,
      seed: 12345,
      form: 'QUICK',
      status: 'IN_PROGRESS',
      totalItems: 44,
      responseCount: 3,
      totalResponseTimeMs: 1234,
      medianResponseTimeMs: 400,
    });

    expect(session).not.toHaveProperty('seed');
    expect(session).not.toHaveProperty('userId');
    expect(session).not.toHaveProperty('totalResponseTimeMs');
    expect(session).toMatchObject({ sessionId: 'session-1', answered: 3 });
  });
});
