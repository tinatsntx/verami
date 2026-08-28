import { afterEach, describe, expect, it, vi } from 'vitest';

import { prisma } from '../db/prisma';
import { validateFaceCheckStepUpload } from './faceCheck';

const attemptFindUniqueMock = vi.spyOn(prisma.faceCheckAttempt, 'findUnique');

afterEach(() => {
  attemptFindUniqueMock.mockReset();
});

describe('Face Check upload preflight', () => {
  const attempt = {
    userId: '11111111-1111-4111-8111-111111111111',
    status: 'pending',
    challengeSteps: ['front'],
    stepNonces: { front: 'nonce-front' },
    stepHashes: {},
    selfieKeys: {},
    expiresAt: new Date(Date.now() + 60_000),
  };

  it('rejects an attempt owned by another member before storage', async () => {
    attemptFindUniqueMock.mockResolvedValue(attempt as any);

    await expect(
      validateFaceCheckStepUpload({
        attemptId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        userId: '22222222-2222-4222-8222-222222222222',
        step: 'front',
        nonce: 'nonce-front',
      }),
    ).rejects.toThrow('facecheck_attempt_not_found');
  });

  it('rejects an invalid challenge nonce before storage', async () => {
    attemptFindUniqueMock.mockResolvedValue(attempt as any);

    await expect(
      validateFaceCheckStepUpload({
        attemptId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        userId: attempt.userId,
        step: 'front',
        nonce: 'wrong-nonce',
      }),
    ).rejects.toThrow('facecheck_invalid_nonce');
  });
});
