import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/moderationCases', () => ({
  createModerationCaseFromReport: vi.fn(async () => ({
    reportId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    caseId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    severity: 'HIGH',
  })),
}));

import { prisma } from '../db/prisma';
import { errorHandler } from '../middleware/errors';
import { createModerationCaseFromReport } from '../services/moderationCases';
import { reportsRouter } from './reports';

const REPORTER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';
const SUBJECT_ID = '33333333-3333-4333-8333-333333333333';
const token = jwt.sign({ sub: REPORTER_ID }, 'test-jwt-secret');

const messageFindUniqueMock = vi.spyOn(prisma.matchMessage, 'findUnique');
const userFindUniqueMock = vi.spyOn(prisma.user, 'findUnique');

const app = express();
app.use(express.json());
app.use('/v1/reports', reportsRouter);
app.use(errorHandler({ error: vi.fn() }));

describe('message report authorization', () => {
  beforeEach(() => {
    messageFindUniqueMock.mockReset();
    userFindUniqueMock.mockReset();
    userFindUniqueMock.mockResolvedValue({ id: REPORTER_ID } as any);
    vi.mocked(createModerationCaseFromReport).mockClear();
  });

  it('does not reveal or report a message from another match', async () => {
    messageFindUniqueMock.mockResolvedValue({
      senderId: SUBJECT_ID,
      matchId: '44444444-4444-4444-8444-444444444444',
      match: { a: OTHER_ID, b: SUBJECT_ID },
    } as any);

    const response = await request(app)
      .post('/v1/reports')
      .set('Authorization', `Bearer ${token}`)
      .send({ targetType: 'message', targetId: 'message-1', reason: 'Please review this' })
      .expect(404);

    expect(response.body.error).toBe('message_not_found');
    expect(createModerationCaseFromReport).not.toHaveBeenCalled();
  });

  it('allows a match participant to report a message in that match', async () => {
    messageFindUniqueMock.mockResolvedValue({
      senderId: SUBJECT_ID,
      matchId: '44444444-4444-4444-8444-444444444444',
      match: { a: REPORTER_ID, b: SUBJECT_ID },
    } as any);

    await request(app)
      .post('/v1/reports')
      .set('Authorization', `Bearer ${token}`)
      .send({ targetType: 'message', targetId: 'message-1', reason: 'Please review this' })
      .expect(201);

    expect(createModerationCaseFromReport).toHaveBeenCalledWith(
      expect.objectContaining({
        reporterUserId: REPORTER_ID,
        subjectUserId: SUBJECT_ID,
        targetType: 'message',
      }),
    );
  });
});
