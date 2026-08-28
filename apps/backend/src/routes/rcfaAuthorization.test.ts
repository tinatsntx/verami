import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { prisma } from '../db/prisma';
import { errorHandler } from '../middleware/errors';
import { router } from './rcfa';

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
  });
});
