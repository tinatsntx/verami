import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/domainEvents', () => ({
  emitMatchFeedbackRecorded: vi.fn(async () => undefined),
}));
vi.mock('../services/matchOutcomeTracking', () => ({
  recordMatchRankingOutcomeForUsers: vi.fn(async () => undefined),
}));

import { prisma } from '../db/prisma';
import { errorHandler } from '../middleware/errors';
import { router } from './feedback';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const USER_EMAIL = 'member@example.com';

const userFindUniqueMock = vi.spyOn(prisma.user, 'findUnique');
const matchFindFirstMock = vi.spyOn(prisma.match, 'findFirst');
const feedbackCreateMock = vi.spyOn(prisma.matchFeedback, 'create');

const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  req.user = { id: USER_ID };
  next();
});
app.use('/v1', router);
app.use(errorHandler({ error: vi.fn() }));

describe('match feedback authorization', () => {
  beforeEach(() => {
    userFindUniqueMock.mockReset().mockResolvedValue({ id: USER_ID, email: USER_EMAIL } as any);
    matchFindFirstMock.mockReset().mockResolvedValue({ id: 'match-1' } as any);
    feedbackCreateMock.mockReset().mockResolvedValue({ id: 'feedback-1' } as any);
  });

  it('rejects a cross-account email selector', async () => {
    await request(app)
      .post('/v1/feedback')
      .send({ email: 'other@example.com', matchId: 'match-1', action: 'more_like_this' })
      .expect(403);

    expect(feedbackCreateMock).not.toHaveBeenCalled();
  });

  it('rejects feedback for a match the member does not belong to', async () => {
    matchFindFirstMock.mockResolvedValueOnce(null);

    await request(app)
      .post('/v1/feedback')
      .send({ email: USER_EMAIL, matchId: 'foreign-match', action: 'hard_no' })
      .expect(404);

    expect(feedbackCreateMock).not.toHaveBeenCalled();
  });

  it('stores feedback for the authenticated match participant', async () => {
    await request(app)
      .post('/v1/feedback')
      .send({ email: USER_EMAIL, matchId: 'match-1', action: 'less_like_this' })
      .expect(200);

    expect(matchFindFirstMock).toHaveBeenCalledWith({
      where: { id: 'match-1', OR: [{ a: USER_ID }, { b: USER_ID }] },
      select: { id: true },
    });
    expect(feedbackCreateMock).toHaveBeenCalledOnce();
  });
});
