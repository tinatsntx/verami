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
const SUBJECT_ID = '33333333-3333-4333-8333-333333333333';
const MISSING_ID = '44444444-4444-4444-8444-444444444444';
const token = jwt.sign({ sub: REPORTER_ID }, 'test-jwt-secret');

const userFindUniqueMock = vi.spyOn(prisma.user, 'findUnique');

const app = express();
app.use(express.json());
app.use('/v1/reports', reportsRouter);
app.use(errorHandler({ error: vi.fn() }));

function sendProfileReport(targetId: string) {
  return request(app)
    .post('/v1/reports')
    .set('Authorization', `Bearer ${token}`)
    .send({ targetType: 'profile', targetId, reason: 'Please review this' });
}

describe('profile report target validation', () => {
  beforeEach(() => {
    userFindUniqueMock.mockReset();
    userFindUniqueMock.mockImplementation(((args: any) =>
      Promise.resolve(
        [REPORTER_ID, SUBJECT_ID].includes(args.where.id) ? { id: args.where.id } : null,
      )) as any);
    vi.mocked(createModerationCaseFromReport).mockClear();
  });

  it('answers 404 for a targetId that is not a UUID without querying it or creating anything', async () => {
    const response = await sendProfileReport('not-a-uuid').expect(404);

    expect(response.body).toEqual({ ok: false, error: 'report_target_not_found' });
    expect(userFindUniqueMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'not-a-uuid' } }),
    );
    expect(createModerationCaseFromReport).not.toHaveBeenCalled();
  });

  it('answers 404 for a UUID that does not belong to an existing user', async () => {
    const response = await sendProfileReport(MISSING_ID).expect(404);

    expect(response.body).toEqual({ ok: false, error: 'report_target_not_found' });
    expect(userFindUniqueMock).toHaveBeenCalledWith({ where: { id: MISSING_ID }, select: { id: true } });
    expect(createModerationCaseFromReport).not.toHaveBeenCalled();
  });

  it('still reports an existing user profile', async () => {
    await sendProfileReport(SUBJECT_ID).expect(201);

    expect(createModerationCaseFromReport).toHaveBeenCalledWith(
      expect.objectContaining({
        reporterUserId: REPORTER_ID,
        subjectUserId: SUBJECT_ID,
        targetType: 'profile',
        targetId: SUBJECT_ID,
      }),
    );
  });
});
