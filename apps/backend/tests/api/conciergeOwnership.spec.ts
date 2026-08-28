import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/ai/openai', () => ({
  conciergeChat: vi.fn(async () => 'Tell me what matters most to you.'),
  extractSnapshotFromTranscript: vi.fn(async () => ({ values: ['kindness'] })),
}));

import { prisma } from '../../src/db/prisma';
import { errorHandler } from '../../src/middleware/errors';
import { router as conciergeRouter } from '../../src/routes/concierge';

const USER_A_ID = '11111111-1111-4111-8111-111111111111';
const USER_B_ID = '22222222-2222-4222-8222-222222222222';
const USER_A_EMAIL = 'owner-a@example.com';
const USER_B_EMAIL = 'owner-b@example.com';

const userFindUniqueMock = vi.spyOn(prisma.user, 'findUnique');
const snapshotFindUniqueMock = vi.spyOn(prisma.conciergeSnapshot, 'findUnique');

const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  const userId = req.get('x-test-user-id');
  if (userId) req.user = { id: userId };
  next();
});
app.use('/v1/concierge', conciergeRouter);
app.use(errorHandler({ error: vi.fn() }));

describe('concierge owner binding', () => {
  beforeEach(() => {
    userFindUniqueMock.mockReset();
    snapshotFindUniqueMock.mockReset();
    userFindUniqueMock.mockImplementation(async (args: any) => {
      const id = args?.where?.id;
      if (id === USER_A_ID) return { id: USER_A_ID, email: USER_A_EMAIL } as any;
      if (id === USER_B_ID) return { id: USER_B_ID, email: USER_B_EMAIL } as any;
      return null;
    });
    snapshotFindUniqueMock.mockResolvedValue(null);
  });

  it('rejects a cross-account email before reading an intake draft', async () => {
    const response = await request(app)
      .get('/v1/concierge/intake/draft')
      .set('x-test-user-id', USER_A_ID)
      .query({ email: USER_B_EMAIL })
      .expect(403);

    expect(response.body.error.code).toBe('FORBIDDEN');
    expect(response.body.error.details.reason).toBe('account_identity_mismatch');
  });

  it('does not let another authenticated account continue an intake session', async () => {
    const started = await request(app)
      .post('/v1/concierge/intake/start')
      .set('x-test-user-id', USER_A_ID)
      .send({ name: 'Owner A', email: USER_A_EMAIL })
      .expect(200);

    const response = await request(app)
      .post('/v1/concierge/intake/reply')
      .set('x-test-user-id', USER_B_ID)
      .send({ sessionId: started.body.sessionId, text: "Trying another member's session" })
      .expect(404);

    expect(response.body.error.code).toBe('NOT_FOUND');
    expect(response.body.error.details.reason).toBe('session_not_found');
  });
});
