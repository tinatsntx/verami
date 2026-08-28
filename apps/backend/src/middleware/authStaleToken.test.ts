import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/signupNotification', () => ({
  notifyNewAccountSignup: vi.fn(async () => undefined),
}));

import { prisma } from '../db/prisma';
import { authMiddleware } from './auth';
import { errorHandler } from './errors';

const UUID_SUBJECT = '11111111-1111-4111-8111-111111111111';
const userFindUniqueMock = vi.spyOn(prisma.user, 'findUnique');
const userCreateMock = vi.spyOn(prisma.user, 'create');
const deletionFindFirstMock = vi.spyOn(prisma.accountDeletionRequest, 'findFirst');

const app = express();
app.use(authMiddleware());
app.get('/member', (req, res) => res.json({ userId: req.user?.id }));
app.use(errorHandler({ error: vi.fn() }));

describe('bearer authentication after account deletion', () => {
  beforeEach(() => {
    userFindUniqueMock.mockReset();
    userCreateMock.mockReset();
    deletionFindFirstMock.mockReset();
  });

  it('rejects a UUID token when its persisted account no longer exists', async () => {
    userFindUniqueMock.mockResolvedValue(null);
    const token = jwt.sign({ sub: UUID_SUBJECT, roles: ['admin'] }, 'test-jwt-secret');

    await request(app).get('/member').set('Authorization', `Bearer ${token}`).expect(401);

    expect(userCreateMock).not.toHaveBeenCalled();
  });

  it('rejects an email token issued before the account deletion completed', async () => {
    userFindUniqueMock.mockResolvedValue(null);
    deletionFindFirstMock.mockResolvedValue({ completedAt: new Date() } as any);
    const token = jwt.sign(
      { sub: 'deleted@example.com', email: 'deleted@example.com', iat: 1_700_000_000 },
      'test-jwt-secret',
      { noTimestamp: true },
    );

    await request(app).get('/member').set('Authorization', `Bearer ${token}`).expect(401);

    expect(userCreateMock).not.toHaveBeenCalled();
  });

  it('rejects a stale deleted-admin token after a same-email account is registered again', async () => {
    userFindUniqueMock.mockResolvedValue({ id: UUID_SUBJECT } as any);
    deletionFindFirstMock.mockResolvedValue({ completedAt: new Date() } as any);
    const token = jwt.sign(
      { sub: 'deleted-admin@example.com', email: 'deleted-admin@example.com', roles: ['admin'], iat: 1_700_000_000 },
      'test-jwt-secret',
      { noTimestamp: true },
    );

    await request(app).get('/member').set('Authorization', `Bearer ${token}`).expect(401);

    expect(userCreateMock).not.toHaveBeenCalled();
  });

  it('does not provision a missing account from an old email bearer without deletion metadata', async () => {
    userFindUniqueMock.mockResolvedValue(null);
    deletionFindFirstMock.mockResolvedValue(null);
    const token = jwt.sign(
      { sub: 'legacy-deleted@example.com', email: 'legacy-deleted@example.com', iat: 1_700_000_000 },
      'test-jwt-secret',
      { noTimestamp: true },
    );

    await request(app).get('/member').set('Authorization', `Bearer ${token}`).expect(401);

    expect(userCreateMock).not.toHaveBeenCalled();
  });

  it('rejects an opaque subject when no active account exists', async () => {
    userFindUniqueMock.mockResolvedValue(null);
    const token = jwt.sign({ sub: 'deleted-opaque-user', roles: ['admin'] }, 'test-jwt-secret');

    await request(app).get('/member').set('Authorization', `Bearer ${token}`).expect(401);
  });

  it('allows deliberate re-registration with a token issued after deletion', async () => {
    userFindUniqueMock.mockResolvedValue(null);
    deletionFindFirstMock.mockResolvedValue({ completedAt: new Date('2020-01-01T00:00:00Z') } as any);
    userCreateMock.mockResolvedValue({ id: UUID_SUBJECT } as any);
    const token = jwt.sign(
      { sub: 'returning@example.com', email: 'returning@example.com' },
      'test-jwt-secret',
    );

    const response = await request(app)
      .get('/member')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(response.body.userId).toBe(UUID_SUBJECT);
  });
});
